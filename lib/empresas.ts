/** Empresas del grupo. Origen único para cabecera, filtros y vistas fusionadas. */
export const EMPRESAS = [
  { codigo: 'SF', nombre: 'SF Bathroom' },
  { codigo: 'DOT', nombre: 'DOT Surfaces' },
  { codigo: 'FUX', nombre: 'Fuxsabany' },
] as const;

export type CodigoEmpresa = (typeof EMPRESAS)[number]['codigo'];

/**
 * Para el rol comercial, FUX y SF son una sola empresa (FUX desaparece
 * comercialmente). Administración y dirección siguen viendo tres.
 */
export const ETIQUETA_SF_FUX = 'SF (+FUX)';

export function esSfOFux(codigo: string | null | undefined): boolean {
  return codigo === 'SF' || codigo === 'FUX';
}

/** Etiqueta que ve el comercial para un código de empresa. */
export function etiquetaEmpresaComercial(codigo: string | null | undefined): string {
  if (!codigo) return '—';
  return esSfOFux(codigo) ? ETIQUETA_SF_FUX : codigo;
}

/** Agrupaciones que ve el comercial: SF (+FUX) y DOT. */
export const EMPRESAS_COMERCIAL = [
  { codigo: 'SF', codigos: ['SF', 'FUX'], nombre: ETIQUETA_SF_FUX },
  { codigo: 'DOT', codigos: ['DOT'], nombre: 'DOT Surfaces' },
] as const;
