
import { describe, expect, it, vi } from 'vitest';

describe('Mocking fundamentals', () => {

  it('tracks function calls', () => {
    const mockFunction = vi.fn();

    mockFunction('delhi');
    mockFunction('mumbai');

    expect(mockFunction).toHaveBeenCalledTimes(2);
    expect(mockFunction).toHaveBeenCalledWith('delhi');
    expect(mockFunction).toHaveBeenCalledWith('mumbai');
  });

  it('mocks a synchronous return value', () => {
    const getPrice = vi.fn().mockReturnValue(5340);

    expect(getPrice()).toBe(5340);
  });

  it('mocks a successful asynchronous response', async () => {
    const fetchHotels = vi.fn().mockResolvedValue([
      {
        name: 'Holtin',
        price: 5340
      }
    ]);

    const result = await fetchHotels('delhi');

    expect(result).toHaveLength(1);
    expect(result[0].price).toBe(5340);
    expect(fetchHotels).toHaveBeenCalledWith('delhi');
  });

  it('mocks a failed asynchronous response', async () => {
    const fetchHotels = vi.fn().mockRejectedValue(
      new Error('Supplier unavailable')
    );

    await expect(fetchHotels()).rejects.toThrow(
      'Supplier unavailable'
    );
  });

  it('simulates two failures followed by success', async () => {
    const fetchHotels = vi.fn()
      .mockRejectedValueOnce(new Error('Attempt 1 failed'))
      .mockRejectedValueOnce(new Error('Attempt 2 failed'))
      .mockResolvedValueOnce([
        {
          name: 'Holtin',
          price: 5340
        }
      ]);

    await expect(fetchHotels()).rejects.toThrow(
      'Attempt 1 failed'
    );

    await expect(fetchHotels()).rejects.toThrow(
      'Attempt 2 failed'
    );

    await expect(fetchHotels()).resolves.toEqual([
      {
        name: 'Holtin',
        price: 5340
      }
    ]);

    expect(fetchHotels).toHaveBeenCalledTimes(3);
  });
});
