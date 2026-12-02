export type SupplierId = 'A' | 'B';

/** Shape returned by the (mock) supplier APIs. */
export interface SupplierHotel {
  hotelId: string;
  name: string;
  price: number;
  city: string;
  commissionPct: number;
}

/** Shape returned to API clients. */
export interface HotelOffer {
  name: string;
  price: number;
  supplier: string; // "Supplier A" | "Supplier B"
  commissionPct: number;
}

export interface FetchSupplierInput {
  supplier: SupplierId;
  city: string;
}

export interface HotelWorkflowInput {
  city: string;
  minPrice?: number;
  maxPrice?: number;
}

export interface HotelWorkflowResult {
  hotels: HotelOffer[];
  /** Suppliers that failed after retries; the result was built from the remaining one. */
  degradedSuppliers: SupplierId[];
}
/** Identifies a hotel dataset stored in Redis. */
export interface HotelSnapshot {
  city: string;
  snapshotId?: string;
}

/** Input for persisting hotel offers. */
export interface SaveHotelsInput extends HotelSnapshot {
  hotels: HotelOffer[];
}

/** Input for filtering stored hotel offers. */
export interface FilterHotelsInput extends HotelSnapshot {
  minPrice?: number;
  maxPrice?: number;
}
