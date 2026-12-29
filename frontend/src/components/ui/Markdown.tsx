import ReactMarkdown, { type Components } from "react-markdown";

const components: Components = {
  // Headings inside a text must not compete with those of the page.
  h1: "h3", h2: "h4", h3: "h5", h4: "h6", h5: "h6",
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline">{children}</a>,
};
/** Text written by a user. Raw HTML is dropped, and so are images, which would let the author track readers. */
export default function Markdown({ children, className = "" }: { children: string; className?: string }) {
  return <div className={`min-w-0 space-y-2 wrap-anywhere [&_blockquote]:border-l-4 [&_blockquote]:border-gray-400 [&_blockquote]:pl-3 [&_code]:rounded [&_code]:bg-gray-500/20 [&_code]:px-1 [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:font-semibold [&_h5]:font-semibold [&_h6]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_ul]:list-disc [&_ul]:pl-5 ${className}`}>
    <ReactMarkdown skipHtml disallowedElements={["img"]} components={components}>{children}</ReactMarkdown>
  </div>;
}
