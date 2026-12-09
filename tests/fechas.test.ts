import { describe, expect, it } from 'vitest';
import { diasEntre, hoyISO, sumarDias, sumarDiasHabiles } from '@/lib/fechas';

describe('diasEntre', () => {
  it('cuenta días naturales', () => {
    expect(diasEntre('2026-01-01', '2026-01-31')).toBe(30);
  });
  it('atraviesa el cambio de hora sin desviarse', () => {
    expect(diasEntre('2026-03-28', '2026-03-30')).toBe(2);
    expect(diasEntre('2026-10-24', '2026-10-26')).toBe(2);
  });
});

describe('sumarDias', () => {
  it('suma y resta', () => {
    expect(sumarDias('2026-01-31', 1)).toBe('2026-02-01');
    expect(sumarDias('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('sumarDiasHabiles', () => {
  it('salta el fin de semana', () => {
    expect(sumarDiasHabiles('2026-12-04', 1)).toBe('2026-12-07');
    expect(sumarDiasHabiles('2026-12-04', 5)).toBe('2026-12-11');
  });
});

describe('hoyISO', () => {
  it('devuelve una fecha ISO válida', () => {
    expect(hoyISO()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
