/** "Label: text" highlights get a bold label, so a list can be scanned. */
export default function Highlight({ text }: { text: string }) {
  const match = /^([^:.]{2,24}): (.+)$/.exec(text)
  if (!match) return <span>{text}</span>
  return (
    <span>
      <strong className="font-semibold">{match[1]}:</strong> {match[2]}
    </span>
  )
}
