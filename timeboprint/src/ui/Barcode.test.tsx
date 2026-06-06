import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { Barcode } from './Barcode';

describe('Barcode', () => {
  it('renders an svg with the barcode class', () => {
    const { container } = render(<Barcode value="6X7rfFVPjhvv84XG" heightMm={9} />);
    expect(container.querySelector('svg.barcode')).not.toBeNull();
  });
});
