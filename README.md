# 108 Saathi

> **DEMO – not connected to real emergency services. Protocol content is reference only.**

**Status: Prototype in progress.** This repository is for a simulated decision-support interface. It is not an operational ambulance dispatch, medical advice, or emergency-response system.

## What it is

108 Saathi explores an AI-assisted interface for ambulance dispatchers in India. The intended prototype flow includes:

- Displaying timestamped Hindi, Gujarati, English, and mixed-language transcripts.
- Filling a dispatcher-editable card with confirmed, guessed, conflicting, and unknown facts.
- Suggesting one clarifying question at a time.
- Showing mock location suggestions and simulated ambulance dispatch.
- Providing fixed, source-attributed reference cards for dispatcher review.
- Showing a separate crew view with simulated status updates.

Features are planned until they are implemented and tested in this repository.

## Non-negotiable safety boundaries

- The system does not speak to the caller.
- The AI must not write, paraphrase, translate, or edit medical instructions.
- A protocol suggestion may contain only an ID from the fixed local protocol library.
- Protocol text is shown exactly as stored and only after dispatcher confirmation.
- Dispatch, vehicles, routes, distance, and ETA are simulated.
- Urgency is provisional decision support, not a diagnosis. Missing information must remain visibly unknown and must not produce a STABLE status by default.
- Demo calls use synthetic data only. Do not enter real caller, patient, or emergency information.
- Do not use this prototype for real calls or clinical decision-making.

## Demo scenarios

The planned demo scenarios are:

1. Hinglish accident with reported bleeding.
2. Gujarati labour case.
3. Noisy cardiac-arrest scenario with a dispatcher-reviewed change to the CPR card.

## Data and integrations

The initial version should run with mock calls, mock locations, mock dispatch, and a local fixed protocol file. Real speech recognition, LLM, maps, dispatch integrations, and cross-device synchronization are not enabled by this README.

The dispatcher and crew views may use local browser storage for a same-browser demo. That is not a substitute for a backend when separate devices need to stay synchronized. Browser `localStorage` is shared only among pages from the same origin, such as tabs on the same site. [MDN reference](https://developer.mozilla.org/en-US/docs/Web/API/Window/storage_event)

## Protocol library

Protocol cards live in `public/protocol-library.json`. Each card must include:

- `id`
- `requiredTriggers`
- `steps` in Hindi, Gujarati, and English
- `doNot`
- `source`
- the tag `reference – not clinically validated`

Before adding any instruction text, record its source, edition/version, page or section, URL, reuse terms, and review status. Do not assume that a publicly accessible manual can be republished. The initial prototype may use empty or clearly marked non-actionable placeholders until content is appropriately reviewed.

## Run locally

Requirements: Node.js version supported by the current Vite release.

```bash
npm install
npm run dev
