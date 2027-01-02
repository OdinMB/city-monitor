import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Footer } from './Footer';
import { countAction } from '../../lib/visitor-stats.js';

vi.mock('../../lib/visitor-stats.js', () => ({ countAction: vi.fn() }));

afterEach(() => cleanup());

describe('Footer', () => {
  it('counts a click on the donate link', () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('link', { name: 'Support Us' }));
    expect(vi.mocked(countAction).mock.calls).toEqual([['Donate click', { place: 'footer' }]]);
  });
});
