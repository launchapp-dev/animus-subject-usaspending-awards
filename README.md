# animus-subject-usaspending-awards

USAspending awards subject backend plugin for Animus.

This plugin reads the public USAspending API and exposes federal award rows as `usaspending.award` subjects. It defaults to contract award type codes `A,B,C,D` over the last 365 days.

## Install

```sh
animus plugin install launchapp-dev/animus-subject-usaspending-awards
```

## Use

```sh
animus subject list --kind usaspending.award --limit 5 --json
```

```sh
animus subject get --kind usaspending.award --id usaspending.award:CONT_AWD_FA945323F0006_9700_FA945322D0005_9700 --json
```

## Configuration

- `USASPENDING_AWARDS_API_URL`: optional USAspending API base URL. Defaults to `https://api.usaspending.gov/api/v2`.
- `USASPENDING_AWARDS_TYPE_CODES`: optional comma-separated award type codes. Defaults to `A,B,C,D`.
- `USASPENDING_AWARDS_START_DATE`: optional search start date formatted `YYYY-MM-DD`. Defaults to 365 days ago.
- `USASPENDING_AWARDS_END_DATE`: optional search end date formatted `YYYY-MM-DD`. Defaults to today.
- `USASPENDING_AWARDS_LOCAL_QUERY`: optional local text query applied to award rows after fetch.
- `USASPENDING_AWARDS_LIMIT`: optional maximum award row count from 1 to 100. Defaults to 20.

## Source

- USAspending API documentation: https://api.usaspending.gov/docs/
- USAspending endpoint index: https://api.usaspending.gov/docs/endpoints
- USAspending API base: https://api.usaspending.gov/api/v2
