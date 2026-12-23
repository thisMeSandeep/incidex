import { suggestPostmortemSection } from "@incidex/core";
import {
  POSTMORTEM_SECTIONS,
  suggestPostmortemSectionSchema,
} from "@incidex/shared";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { McpContext } from "../admit";
import { idempotencyKey, incidentId } from "./common";
import { defineWriteTool } from "./define";

const { section, text } = suggestPostmortemSectionSchema.shape;
const suggestInput = z.strictObject({
  incidentId,
  section: section.describe(
    `Which section. ${POSTMORTEM_SECTIONS.map(({ field, hint }) => `${field}: ${hint}`).join(" ")}`,
  ),
  text: text.describe(
    'The proposed text, plain: one paragraph per line, bullets start with "- ". No headings or other Markdown. After a statement that rests on a timeline event, link it with [[evt:<the event\'s id>]], from get_incident.',
  ),
  idempotencyKey,
});

export function registerPostmortemTools(
  server: McpServer,
  context: McpContext,
): void {
  defineWriteTool(
    server,
    context,
    {
      name: "suggest_postmortem_section",
      title: "Suggest postmortem section",
      description:
        "Propose text for one section of a resolved incident's postmortem. It does not change the postmortem: people see it next to the section and add or dismiss it. Say only what the incident's record shows. Returns the suggestion as JSON.",
      input: suggestInput,
    },
    suggestPostmortemSection,
  );
}
