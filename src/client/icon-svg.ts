import '@matita/icons/pencil.css';

import { toSvg, type SketchIconData } from '@matita/icons';

export const matitaSvg = (icon: SketchIconData, color: string, size = 20, strokeWidth = 2): string =>
  toSvg(icon, { size, color, strokeWidth, pencil: true });
