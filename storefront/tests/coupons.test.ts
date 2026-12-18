import { describe, expect, it } from 'vitest';
import {
  evaluateCoupon,
  normalizeCouponCode,
  type CouponRow,
} from '../src/lib/coupons';

function coupon(overrides: Partial<CouponRow> = {}): CouponRow {
  return {
    code: 'SKYDEMON',
    kind: 'percent',
    value: 10,
    min_subtotal: 0,
    max_uses: null,
    used_count: 0,
    starts_at: null,
    ends_at: null,
    is_active: true,
    ...overrides,
  };
}

describe('normalizeCouponCode', () => {
  it('recorta, sube a mayúsculas y quita espacios internos', () => {
    expect(normalizeCouponCode('  skydemon ')).toBe('SKYDEMON');
    expect(normalizeCouponCode('sky demon')).toBe('SKYDEMON');
    expect(normalizeCouponCode(null)).toBe('');
  });
});

describe('evaluateCoupon', () => {
  it('SKYDEMON aplica 10 % sobre el subtotal', () => {
    const r = evaluateCoupon(coupon(), 200);
    expect(r).toEqual({ ok: true, code: 'SKYDEMON', kind: 'percent', value: 10, discount: 20 });
  });

  it('redondea a dos decimales', () => {
    const r = evaluateCoupon(coupon(), 19.99);
    expect(r.ok && r.discount).toBe(2);
  });

  it('rechaza cupones inactivos o inexistentes', () => {
    expect(evaluateCoupon(null, 100)).toEqual({ ok: false, reason: 'invalid' });
    expect(evaluateCoupon(coupon({ is_active: false }), 100)).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('respeta el mínimo de compra', () => {
    const r = evaluateCoupon(coupon({ min_subtotal: 150 }), 100);
    expect(r).toEqual({ ok: false, reason: 'min_subtotal' });
  });

  it('marca agotado cuando alcanza el máximo de usos', () => {
    const r = evaluateCoupon(coupon({ max_uses: 5, used_count: 5 }), 100);
    expect(r).toEqual({ ok: false, reason: 'exhausted' });
  });

  it('valida ventana de fechas', () => {
    const future = new Date(Date.now() + 86400000).toISOString();
    const past = new Date(Date.now() - 86400000).toISOString();
    expect(evaluateCoupon(coupon({ starts_at: future }), 100)).toEqual({
      ok: false,
      reason: 'not_started',
    });
    expect(evaluateCoupon(coupon({ ends_at: past }), 100)).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('cupón fijo nunca descuenta más que el subtotal', () => {
    const r = evaluateCoupon(coupon({ kind: 'fixed', value: 500 }), 100);
    expect(r.ok && r.discount).toBe(100);
  });
});
