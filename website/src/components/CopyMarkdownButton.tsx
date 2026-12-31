'use client';

import { CopyPageButton } from './Sections';

/** Copy-page menu for statically rendered pages: the markdown is built on the server and passed in as text. */
export function CopyMarkdownButton({ markdown, llmIntro }: { markdown: string; llmIntro: string }) {
  return <CopyPageButton getMarkdown={() => markdown} llmIntro={llmIntro} />;
}
