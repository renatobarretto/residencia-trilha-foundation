import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { OrderEvent, OrderProcessor, ProcessingResult } from "./types.js";

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

const tableName = () => process.env.MARKETPLACE_TABLE_NAME
  ?? (() => { throw new Error("MARKETPLACE_TABLE_NAME is required."); })();

type CancellationReason = { Code?: string };

const transactionCancellationReasons = (error: unknown): CancellationReason[] => {
  if (!(error instanceof Error) || error.name !== "TransactionCanceledException") return [];
  return (error as Error & { CancellationReasons?: CancellationReason[] }).CancellationReasons ?? [];
};

// A failed condition inside TransactWriteItems cancels the whole transaction and rolls back
// every item, so the failed index names the condition that rejected the order.
const rejectedByStockCondition = (error: unknown): boolean =>
  transactionCancellationReasons(error)[0]?.Code === "ConditionalCheckFailed";

const rejectedByOrderCondition = (error: unknown): boolean => {
  const reasons = transactionCancellationReasons(error);
  return reasons[0]?.Code !== "ConditionalCheckFailed"
    && reasons[1]?.Code === "ConditionalCheckFailed";
};

const isConditionalCheckFailure = (error: unknown): boolean =>
  error instanceof Error && error.name === "ConditionalCheckFailedException";

export class DynamoDbOrderProcessor implements OrderProcessor {
  constructor(private readonly documentClient = client) {}

  async process(order: OrderEvent): Promise<ProcessingResult> {
    const orderKey = `ORDER#${order.orderId}`;
    const existing = await this.documentClient.send(new GetCommand({
      TableName: tableName(),
      Key: { pk: orderKey },
      ConsistentRead: true,
    }));
    const currentStatus = existing.Item?.status;
    if (currentStatus === "processed" || currentStatus === "failed") {
      return { status: "duplicate", orderId: order.orderId };
    }
    if (existing.Item && currentStatus !== "pending") {
      throw new Error(`Order ${order.orderId} has unsupported status ${currentStatus}.`);
    }

    const productKey = `PRODUCT#${order.productId}`;
    const createdAt = order.occurredAt;
    const orderWrite = existing.Item ? {
      Update: {
        TableName: tableName(),
        Key: { pk: orderKey },
        UpdateExpression: "SET #status = :processed, processedAt = :processedAt",
        ConditionExpression: "attribute_exists(pk) AND #status = :pending AND idempotencyKey = :idempotencyKey",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: {
          ":pending": "pending",
          ":processed": "processed",
          ":processedAt": new Date().toISOString(),
          ":idempotencyKey": order.idempotencyKey,
        },
      },
    } : {
      Put: {
        TableName: tableName(),
        Item: {
          pk: orderKey,
          entityType: "ORDER",
          id: order.orderId,
          buyerId: order.buyerId,
          sellerId: order.sellerId,
          productId: order.productId,
          quantity: order.quantity,
          status: "processed",
          idempotencyKey: order.idempotencyKey,
          createdAt,
        },
        ConditionExpression: "attribute_not_exists(pk)",
      },
    };

    try {
      await this.documentClient.send(new TransactWriteCommand({
        TransactItems: [
          {
            Update: {
              TableName: tableName(),
              Key: { pk: productKey },
              UpdateExpression: "SET stock = stock - :quantity, updatedAt = :updatedAt",
              ConditionExpression: "attribute_exists(pk) AND stock >= :quantity",
              ExpressionAttributeValues: {
                ":quantity": order.quantity,
                ":updatedAt": new Date().toISOString(),
              },
            },
          },
          orderWrite,
        ],
      }));
    } catch (error) {
      if (rejectedByStockCondition(error)) {
        const marked = await this.markOrderFailed(orderKey);
        return marked
          ? {
            status: "failed",
            orderId: order.orderId,
            productId: order.productId,
            quantity: order.quantity,
          }
          : { status: "duplicate", orderId: order.orderId };
      }
      if (rejectedByOrderCondition(error)) {
        return { status: "duplicate", orderId: order.orderId };
      }
      throw error;
    }

    return {
      status: "processed",
      orderId: order.orderId,
      productId: order.productId,
      quantity: order.quantity,
    };
  }

  private async markOrderFailed(orderKey: string): Promise<boolean> {
    try {
      await this.documentClient.send(new UpdateCommand({
        TableName: tableName(),
        Key: { pk: orderKey },
        UpdateExpression: "SET #status = :failed, failedAt = :failedAt",
        ConditionExpression: "attribute_exists(pk) AND #status = :pending",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: {
          ":pending": "pending",
          ":failed": "failed",
          ":failedAt": new Date().toISOString(),
        },
      }));
      return true;
    } catch (error) {
      // Another delivery already moved the order out of "pending", so the state is decided.
      if (isConditionalCheckFailure(error)) return false;
      throw error;
    }
  }
}
