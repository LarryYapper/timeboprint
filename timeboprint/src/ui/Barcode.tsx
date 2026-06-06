import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { X_DIM_MM, QUIET_MODULES } from '../core/barcode';

const PX_PER_MM = 96 / 25.4; // CSS px per mm (1 CSS px = 1/96 inch)

interface Props { value: string; heightMm: number; }

export function Barcode({ value, heightMm }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    JsBarcode(el, value, {
      format: 'CODE128',
      displayValue: false,
      width: X_DIM_MM * PX_PER_MM,
      height: heightMm * PX_PER_MM,
      margin: QUIET_MODULES * X_DIM_MM * PX_PER_MM,
      background: '#ffffff',
      lineColor: '#000000',
    });
  }, [value, heightMm]);
  return <svg ref={ref} className="barcode" />;
}
