import { describe, expect, it } from 'vitest';
import { etiquetaEmpresaComercial, esSfOFux, EMPRESAS_COMERCIAL } from '@/lib/empresas';

describe('agrupación comercial', () => {
  it('SF y FUX comparten etiqueta', () => {
    expect(etiquetaEmpresaComercial('SF')).toBe('SF (+FUX)');
    expect(etiquetaEmpresaComercial('FUX')).toBe('SF (+FUX)');
  });
  it('DOT se queda aparte', () => {
    expect(etiquetaEmpresaComercial('DOT')).toBe('DOT');
  });
  it('el comercial ve dos grupos', () => {
    expect(EMPRESAS_COMERCIAL.map((e) => e.codigo)).toEqual(['SF', 'DOT']);
    expect(EMPRESAS_COMERCIAL[0].codigos).toEqual(['SF', 'FUX']);
  });
  it('esSfOFux', () => {
    expect(esSfOFux('FUX')).toBe(true);
    expect(esSfOFux('DOT')).toBe(false);
  });
});
