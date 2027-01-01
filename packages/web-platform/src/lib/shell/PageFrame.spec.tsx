import { render, screen, within } from '@testing-library/react';
import { Button } from '@ksojecki/purpose-ui/actions';
import { PageFrame } from './PageFrame';

describe('PageFrame', () => {
  it('places optional breadcrumbs above the page heading', () => {
    const { container } = render(
      <PageFrame breadcrumbs={<nav aria-label="Breadcrumb">Categories &gt; Food</nav>} title="Demo">
        <p>Page content</p>
      </PageFrame>,
    );

    const frame = container.firstElementChild;
    expect(frame).not.toBeNull();
    const navigation = within(frame as HTMLElement).getByRole('navigation', {
      name: 'Breadcrumb',
    });
    const heading = within(frame as HTMLElement).getByRole('heading', { name: 'Demo' });
    expect(navigation.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('sizes action buttons small without a descendant selector', () => {
    const { container } = render(
      <PageFrame actions={<Button purpose="save">Save</Button>} title="Demo">
        <p>Page content</p>
      </PageFrame>,
    );

    expect(screen.getByRole('button', { name: 'Save' }).classList.contains('btn-sm')).toBe(true);
    expect(container.innerHTML).not.toContain('[&_');
  });
});
