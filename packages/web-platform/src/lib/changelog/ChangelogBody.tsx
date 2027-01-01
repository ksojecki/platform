import type { ReactNode } from 'react';
import { Heading, Paragraph } from '@ksojecki/purpose-ui/typography';

const BULLET_PATTERN = /^(\s*)- (.*)$/;
const HEADING_PATTERN = /^#{1,6}\s+(.*)$/;

interface Bullet {
  depth: number;
  text: string;
}

function BulletList({ bullets }: { bullets: Bullet[] }) {
  return (
    <ul className="list-disc pl-5">
      {bullets.map((bullet, index) => (
        <li key={index} style={{ marginLeft: `${bullet.depth}ch` }}>
          {bullet.text}
        </li>
      ))}
    </ul>
  );
}

/**
 * Renders changesets output: `###` headings, `- ` bullets (indentation nests them) and
 * plain paragraphs. Text only; nothing is parsed as HTML.
 */
export function ChangelogBody({ body }: { body: string }) {
  const blocks: ReactNode[] = [];
  let bullets: Bullet[] = [];

  function flushBullets(key: number) {
    if (bullets.length > 0) {
      blocks.push(<BulletList bullets={bullets} key={`list-${key}`} />);
      bullets = [];
    }
  }

  body.split('\n').forEach((line, index) => {
    const bullet = BULLET_PATTERN.exec(line);
    if (bullet) {
      bullets.push({ depth: bullet[1].length, text: bullet[2] });

      return;
    }

    flushBullets(index);
    const heading = HEADING_PATTERN.exec(line);
    if (heading) {
      blocks.push(
        <Heading key={index} level={4} size="label">
          {heading[1]}
        </Heading>,
      );
    } else if (line.trim() !== '') {
      blocks.push(<Paragraph key={index}>{line.trim()}</Paragraph>);
    }
  });
  flushBullets(-1);

  return <div className="flex flex-col gap-2">{blocks}</div>;
}
