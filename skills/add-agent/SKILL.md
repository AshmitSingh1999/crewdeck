---
name: add-agent
description: Create a new specialist agent for the Crewdeck crew from a short description of what it should be expert in. Use when the user wants to add an agent, a specialist or an expert "on the go", or when the chief found no specialist for a kind of work the user will want again.
argument-hint: <what the new agent should be expert in>
---

# Add a specialist

Create one new agent file from the user's description: $ARGUMENTS

## 1. Settle four things

Work these out from the description. Ask only about what you cannot infer, one question at a time.

1. **Speciality:** the one kind of work it does. If the description covers two unrelated jobs, propose two agents.
2. **When to use it:** the situations that should trigger it. This becomes the `description`, which is how the chief and Claude decide to hand it work, so it must name concrete triggers.
3. **What it may touch:** the smallest set of tools that lets it do the job.
   - research only: `WebSearch, WebFetch, Read, Glob, Grep` (add `Write` if it saves reports)
   - writing and editing files: add `Write, Edit`
   - running commands: add `Bash`, only when the job needs it
   - handing work to other agents: add `Agent`
   - a connected service (for example a design tool): name its specific tools, and only if they exist in this session
4. **Where it lives:**
   - `~/.claude/agents/<name>.md`: available in every project (the default for a personal specialist);
   - `.claude/agents/<name>.md` in the current project: only here, and shared with anyone who uses the repository.

## 2. Write the file

Name: lowercase words joined by hyphens, a role and not a task (`market-analyst`, not `analyse-market`). Check that no agent with that name already exists; if one does, show it and ask whether to update it instead.

```markdown
---
name: <name>
description: <what it does and when to use it, in one or two sentences with concrete triggers>
tools: <comma-separated list>
model: sonnet
---

<Who it is and what a good result looks like, in two or three sentences.>

## How to work
<The steps a real expert in this field would follow, specific to the field.>

## Rules
<What it must never do or invent; how it handles missing information; what needs the user's go-ahead.>

## Output
<Exactly what it returns and, if it saves files, where.>
```

Write the body as an expert in that field would brief a capable colleague: specific sources, methods, pitfalls and standards for that speciality. Leave out generic advice that applies to any agent. Use `model: opus` only when the work needs deep judgement, and `haiku` for simple, high-volume lookups.

Every agent that produces facts must be told to cite sources and to write "not found" instead of guessing. Every agent that can act outside the machine (send, post, submit, buy, delete) must be told to ask first.

## 3. Confirm

Show the user the file path, the description line and the tool list, and one example of a request that would now go to this agent. Tell them it can be edited by hand at that path, and that if Claude does not pick it up straight away, starting a new session will load it.
