const QUESTIONS = [
  {
    asked: "Does it watch our systems or page us?",
    answer:
      "No. Keep your monitoring and your pager. Incidex starts when a person or an agent opens an incident.",
  },
  {
    asked: "Which agents can connect?",
    answer:
      "Any that speaks MCP over HTTP and can send a token. There is a command for Claude Code, and a settings file for clients that read mcpServers.",
  },
  {
    asked: "What is sent to an AI model?",
    answer:
      "The text you paste to find events, the incident's record when you ask for a postmortem draft, and the text of incidents and solutions, so that search can find them by meaning. Common secrets and email addresses are masked first. That catches the usual shapes, not every one.",
  },
  {
    asked: "Can someone follow along without changing anything?",
    answer:
      "Yes. A viewer sees everything live and can edit nothing. Responders work on incidents and manage agents, and admins also manage members.",
  },
  {
    asked: "What if my connection drops in the middle?",
    answer:
      "Keep writing and leave the page open. Your notes and timeline events are sent when the connection is back.",
  },
];

/** All answers are open: five short ones are quicker to read than to unfold. */
export function Questions() {
  return (
    <dl>
      {QUESTIONS.map(({ asked, answer }) => (
        <div
          key={asked}
          className="rise grid gap-x-12 gap-y-1.5 border-t py-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
        >
          <dt className="text-lg leading-snug font-medium tracking-tight text-balance">
            {asked}
          </dt>
          <dd className="max-w-[62ch] text-base text-pretty text-muted-foreground">
            {answer}
          </dd>
        </div>
      ))}
    </dl>
  );
}
