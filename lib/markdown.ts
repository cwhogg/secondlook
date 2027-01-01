import { unified } from "unified"
import remarkParse from "remark-parse"
import remarkGfm from "remark-gfm"
import remarkRehype from "remark-rehype"
import rehypeStringify from "rehype-stringify"

export async function markdownToHtml(markdown: string): Promise<string> {
  const result = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype)
    .use(rehypeStringify)
    .process(markdown)

  // A table scrolls inside its own box on a phone instead of widening the page
  // (.mdx-content .table-wrapper in globals.css).
  return (
    result
      .toString()
      .replace(/<table>/g, '<div class="table-wrapper"><table>')
      .replace(/<\/table>/g, "</table></div>")
      // Articles link to the start of a case. Older ones point at the form
      // that the interview replaced; send those straight to the interview.
      .replace(/href="(?:https?:\/\/(?:www\.)?secondlookdx\.com)?\/step-[1-5]\/?"/g, 'href="/start"')
      // A paragraph that is nothing but one link is a call to action and is
      // drawn as a button (.mdx-content p.cta-line in globals.css). A link
      // inside a sentence stays a link.
      .replace(/<p>(\s*<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<\/a>\s*)<\/p>/g, '<p class="cta-line">$1</p>')
  )
}
