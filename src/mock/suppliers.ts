import { Router } from 'express';
import type { SupplierHotel } from '../types';
import { logger } from '../logger';

const h = (hotelId: string, name: string, price: number, city: string, commissionPct: number): SupplierHotel => ({
  hotelId,
  name,
  price,
  city,
  commissionPct,
});

// Deliberately overlapping names between A and B (Holtin, Radison, Taj Palace, Lemon Tree).
const DATA: Record<'A' | 'B', SupplierHotel[]> = {
  A: [
    h('a1', 'Holtin', 6000, 'delhi', 10),
    h('a2', 'Radison', 5900, 'delhi', 13),
    h('a3', 'Taj Palace', 14200, 'delhi', 12),
    h('a4', 'Lemon Tree', 4800, 'delhi', 15),
    h('a5', 'The Leela', 12500, 'delhi', 11),
    h('a6', 'Imperial', 11000, 'delhi', 9),
    h('a7', 'Holtin', 7200, 'mumbai', 10),
    h('a8', 'Sea Princess', 8800, 'mumbai', 12),
    h('a9', 'Trident', 13000, 'mumbai', 11),
  ],
  B: [
    h('b1', 'Holtin', 5340, 'delhi', 20),
    h('b2', 'Radison', 6100, 'delhi', 11),
    h('b3', 'Taj Palace', 13800, 'delhi', 14),
    h('b4', 'Lemon Tree', 4800, 'delhi', 18), // price tie with A -> higher commission wins
    h('b5', 'The Oberoi', 15500, 'delhi', 10),
    h('b6', 'Ibis', 3900, 'delhi', 16),
    h('b7', 'Holtin', 6900, 'mumbai', 15),
    h('b8', 'Sea Princess', 9100, 'mumbai', 10),
    h('b9', 'Taj Lands End', 14500, 'mumbai', 13),
  ],
};

const down: Record<'A' | 'B', boolean> = { A: false, B: false };

export const mockSupplierRouter = Router();

for (const id of ['A', 'B'] as const) {
  const base = `/supplier${id}`;

  mockSupplierRouter.get(`${base}/hotels`, (req, res) => {
    if (down[id]) {
      logger.warn({ supplier: id }, 'mock supplier is simulated DOWN');
      return res.status(503).json({ error: `Supplier ${id} unavailable` });
    }
    const city = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : undefined;
    res.json(city ? DATA[id].filter((x) => x.city === city) : DATA[id]);
  });

  mockSupplierRouter.get(`${base}/health`, (_req, res) => {
    if (down[id]) return res.status(503).json({ status: 'down' });
    res.json({ status: 'up' });
  });
}

/** Test helper for the Postman "supplier down" scenario: POST /admin/suppliers/A/down | up */
mockSupplierRouter.post('/admin/suppliers/:id/:state', (req, res) => {
  const id = req.params.id.toUpperCase();
  const state = req.params.state;
  if ((id !== 'A' && id !== 'B') || (state !== 'down' && state !== 'up')) {
    return res.status(400).json({ error: 'Use /admin/suppliers/{A|B}/{down|up}' });
  }
  down[id] = state === 'down';
  logger.info({ supplier: id, down: down[id] }, 'mock supplier state changed');
  res.json({ supplier: id, down: down[id] });
});
