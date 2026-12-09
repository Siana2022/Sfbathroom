import { describe, expect, it } from 'vitest';
import { decimal, eur, fecha, numero, pct } from '@/lib/formato';

/** Quita separadores y símbolos: el formato exacto depende del ICU del entorno. */
const soloDigitos = (s: string) => s.replace(/[^\d]/g, '');

describe('formato', () => {
  it('formatea euros sin decimales', () => {
    expect(soloDigitos(eur(1234.6))).toBe('1235');
    expect(soloDigitos(eur(0))).toBe('0');
  });
  it('formatea números y decimales', () => {
    expect(soloDigitos(numero(1234.6))).toBe('1235');
    expect(soloDigitos(decimal(1234.6))).toBe('123460');
  });
  it('pct lleva signo solo en positivo', () => {
    expect(pct(3.2)).toBe('+3,2 %');
    expect(pct(-3.2)).toBe('-3,2 %');
  });
  it('fecha convierte ISO a dd/mm/aaaa', () => {
    expect(fecha('2026-12-09')).toBe('9/12/2026');
    expect(fecha(null)).toBe('—');
  });
});
