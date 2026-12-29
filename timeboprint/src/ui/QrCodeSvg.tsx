import { useMemo } from 'react';
import { encodeQrCode, qrMatrixToSvgPath } from '../core/qrcode';

export function QrCodeSvg({
  value,
  size = 132,
  label,
  className,
}: {
  value: string;
  size?: number;
  label: string;
  className?: string;
}) {
  const rendered = useMemo(() => {
    try {
      const matrix = encodeQrCode(value);
      return qrMatrixToSvgPath(matrix, 4);
    } catch {
      return null;
    }
  }, [value]);

  if (!rendered) return null;

  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox={`0 0 ${rendered.viewBoxSize} ${rendered.viewBoxSize}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label}
    >
      <rect width={rendered.viewBoxSize} height={rendered.viewBoxSize} fill="#ffffff" />
      <path d={rendered.path} fill="#141311" />
    </svg>
  );
}
