export type Product = {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  stock: number;
  sellerId: string;
  imageKeys: string[];
  imageKey?: string | null;
  createdAt: string;
};

export type ProductInput = Product;

export type ProductChanges = {
  name: string;
  description: string;
  priceCents: number;
  imageKeys: string[];
  // `expected` is the stock the seller read before saving, so the write fails
  // instead of overwriting a decrement an order made after that read.
  stock?: {
    value: number;
    expected: number;
  };
};

export interface ProductsRepository {
  list(): Promise<Product[]>;
  findById(productId: string): Promise<Product | null>;
  create(product: ProductInput): Promise<Product>;
  // Writes only while the stored stock still equals expectedStock. Resolves to
  // null when the product is gone or its stock moved since that value was read.
  update(product: ProductInput, expectedStock: number): Promise<Product | null>;
  remove(productId: string): Promise<void>;
}
