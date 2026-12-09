import { describe, expect, it } from 'vitest';
import { netaDeDocumento, signoDocumento } from '@/lib/datos/neta';

describe('netaDeDocumento', () => {
  it('deja positiva una factura', () => {
    expect(netaDeDocumento('factura', 100)).toBe(100);
  });
  it('deja negativa una factura que ya viene negativa', () => {
    expect(netaDeDocumento('factura', -100)).toBe(100);
  });
  it('resta los abonos aunque vengan en positivo', () => {
    expect(netaDeDocumento('abono', 50)).toBe(-50);
  });
  it('no duplica el signo de un abono ya negativo', () => {
    expect(netaDeDocumento('abono', -50)).toBe(-50);
  });
  it('trata nota_cargo como positivo', () => {
    expect(netaDeDocumento('nota_cargo', 30)).toBe(30);
  });
});

describe('signoDocumento', () => {
  it('devuelve -1 para abono y +1 para el resto', () => {
    expect(signoDocumento('abono')).toBe(-1);
    expect(signoDocumento('factura')).toBe(1);
    expect(signoDocumento(null)).toBe(1);
  });
});
