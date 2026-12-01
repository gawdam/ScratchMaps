export type MapColors = { land: string; ocean: string };

export const defaultMapColors: MapColors = { land: '#efe2c2', ocean: '#8fb8c4' };
export const mapInk = '#24160c';
export const mapCoastShadow = '#5c3d24';
export const mapOceanDeep = '#6f9eab';
export const mapRiver = '#255c78';
export const markerColor = '#c93b2b';
export const foilBase = '#c93b2b';
export const foilStripe = '#b33022';

export const coastlineContours = [42, 32, 22, 12] as const;
export const landBorderShading: [number, number][] = [[15, 0.06], [6, 0.10]];
