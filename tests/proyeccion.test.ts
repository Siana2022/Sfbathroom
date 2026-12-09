import { describe, expect, it } from 'vitest';
import { proyeccionAnual } from '@/lib/proyeccion';
import { hoyISO } from '@/lib/fechas';

describe('proyeccionAnual', () => {
  it('no proyecta ejercicios cerrados', () => {
    expect(proyeccionAnual(1000, 2020)).toBeNull();
  });
  it('proyecta por encima de lo facturado en el año en curso', () => {
    const anio = Number(hoyISO().slice(0, 4));
    const p = proyeccionAnual(1_000_000, anio);
    expect(p).not.toBeNull();
    expect(p as number).toBeGreaterThan(1_000_000);
  });
  it('sin facturación proyecta 0', () => {
    const anio = Number(hoyISO().slice(0, 4));
    expect(proyeccionAnual(0, anio)).toBe(0);
  });
});
