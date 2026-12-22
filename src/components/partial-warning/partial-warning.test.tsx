import { render, screen } from '@testing-library/react';

import { PartialWarning } from './partial-warning';

describe('PartialWarning', () => {
  it('shows nothing when the whole source fits', () => {
    const { container } = render(
      <PartialWarning
        kind='url'
        limits={{ keptChars: 500, totalChars: 500, pageCut: false }}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('says how much of the text the AI reads', () => {
    render(
      <PartialWarning
        kind='text'
        limits={{ keptChars: 19_950, totalChars: 80_000, pageCut: false }}
      />,
    );
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('Only part of this text is here.');
    expect(note).toHaveTextContent('about 80,000 characters');
    expect(note).toHaveTextContent('only the first 19,950 (24%)');
    expect(note).not.toHaveTextContent('2 MB');
  });

  it('warns when the download limit cut the page', () => {
    render(
      <PartialWarning
        kind='url'
        limits={{ keptChars: 9_000, totalChars: 9_000, pageCut: true }}
      />,
    );
    expect(screen.getByRole('note')).toHaveTextContent(
      'larger than the 2 MB download limit',
    );
  });

  it('uses lesson words on a lesson page', () => {
    render(
      <PartialWarning
        kind='file'
        lesson
        limits={{ keptChars: 19_950, totalChars: 80_000, pageCut: false }}
      />,
    );
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('Only part of this file is here.');
    expect(note).toHaveTextContent(
      'The lesson uses only the first 19,950 (24%).',
    );
    expect(note).toHaveTextContent('start a new lesson');
    expect(note).not.toHaveTextContent('does not say');
    expect(note).not.toHaveTextContent('Text you paste');
  });

  it('gives the file reason, not the download limit, when a file was cut', () => {
    render(
      <PartialWarning
        kind='file'
        limits={{ keptChars: 9_000, totalChars: 9_000, pageCut: true }}
      />,
    );
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('Only part of this file is here.');
    expect(note).toHaveTextContent('We read the first 60 pages of a PDF');
    expect(note).not.toHaveTextContent('2 MB');
  });
});
