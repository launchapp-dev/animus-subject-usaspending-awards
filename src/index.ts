import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-usaspending-awards";
const VERSION = "0.1.0";
const SUBJECT_KIND = "usaspending.award";
const DEFAULT_API_URL = "https://api.usaspending.gov/api/v2";
const DEFAULT_AWARD_TYPE_CODES = "A,B,C,D";

interface Config {
  apiUrl: string;
  awardTypeCodes: string[];
  startDate: string;
  endDate: string;
  localQuery?: string;
  limit: number;
}

interface SearchAwardRow {
  internal_id?: number;
  "Award ID"?: string;
  "Recipient Name"?: string;
  "Start Date"?: string;
  "End Date"?: string;
  "Award Amount"?: number;
  "Awarding Agency"?: string;
  "Awarding Sub Agency"?: string;
  "Award Type"?: string | null;
  awarding_agency_id?: number;
  agency_slug?: string;
  generated_internal_id?: string;
}

interface AwardRecord {
  generatedId: string;
  internalId?: number;
  awardId?: string;
  recipientName?: string;
  recipientState?: string;
  startDate?: string;
  endDate?: string;
  lastModifiedDate?: string;
  awardAmount?: number;
  awardingAgency?: string;
  awardingSubAgency?: string;
  fundingAgency?: string;
  fundingSubAgency?: string;
  agencySlug?: string;
  awardType?: string | null;
  awardTypeCode?: string;
  description?: string;
  raw: unknown;
}

interface SearchResponse {
  results?: SearchAwardRow[];
}

interface AwardDetail {
  id?: number;
  generated_unique_award_id?: string;
  piid?: string;
  type?: string;
  type_description?: string;
  total_obligation?: number;
  description?: string;
  recipient?: {
    recipient_name?: string;
    location?: {
      state_code?: string;
      state_name?: string;
      city_name?: string;
    };
  };
  awarding_agency?: AgencyBlock;
  funding_agency?: AgencyBlock;
  period_of_performance?: {
    start_date?: string;
    end_date?: string;
    last_modified_date?: string;
  };
}

interface AgencyBlock {
  toptier_agency?: {
    name?: string;
    slug?: string;
    abbreviation?: string;
  };
  subtier_agency?: {
    name?: string;
    abbreviation?: string;
  };
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeApiUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).trim().replace(/\/+$/, "") || fallback;
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function defaultStartDate(now = new Date()): string {
  const start = new Date(now.getTime());
  start.setUTCDate(start.getUTCDate() - 365);
  return dateOnly(start);
}

function defaultEndDate(now = new Date()): string {
  return dateOnly(now);
}

function normalizeAwardTypeCodes(raw: string | undefined, fallback = DEFAULT_AWARD_TYPE_CODES): string[] {
  const values = (raw ?? fallback)
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return [...new Set(values)].length > 0 ? [...new Set(values)] : fallback.split(",");
}

function readConfig(): Config {
  return {
    apiUrl: normalizeApiUrl(optionalEnv("USASPENDING_AWARDS_API_URL"), DEFAULT_API_URL),
    awardTypeCodes: normalizeAwardTypeCodes(optionalEnv("USASPENDING_AWARDS_TYPE_CODES")),
    startDate: optionalEnv("USASPENDING_AWARDS_START_DATE") ?? defaultStartDate(),
    endDate: optionalEnv("USASPENDING_AWARDS_END_DATE") ?? defaultEndDate(),
    localQuery: optionalEnv("USASPENDING_AWARDS_LOCAL_QUERY"),
    limit: readPositiveInt(optionalEnv("USASPENDING_AWARDS_LIMIT"), 20, 100),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function usaspendingAwardSubjectId(record: AwardRecord): string {
  return `${SUBJECT_KIND}:${encodePart(record.generatedId)}`;
}

function parseUsaspendingAwardSubjectId(id: string): string {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const generatedId = decodePart(raw).trim();
  if (!generatedId) throw new Error(`expected id '${SUBJECT_KIND}:<generated_internal_id>', got '${id}'`);
  return generatedId;
}

function normalized(value: string | undefined, maxLength = 64): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug.slice(0, maxLength).replace(/-+$/g, "") || undefined;
}

function timestampFromDate(value: string | undefined, fallback = new Date().toISOString()): string {
  const trimmed = value?.trim();
  if (!trimmed) return fallback;
  const date = new Date(`${trimmed.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

function recordFromSearch(row: SearchAwardRow): AwardRecord {
  const generatedId = row.generated_internal_id?.trim();
  if (!generatedId) throw new Error("USAspending award row is missing generated_internal_id");
  return {
    generatedId,
    internalId: row.internal_id,
    awardId: row["Award ID"],
    recipientName: row["Recipient Name"],
    startDate: row["Start Date"],
    endDate: row["End Date"],
    awardAmount: row["Award Amount"],
    awardingAgency: row["Awarding Agency"],
    awardingSubAgency: row["Awarding Sub Agency"],
    agencySlug: row.agency_slug,
    awardType: row["Award Type"],
    raw: row,
  };
}

function recordFromDetail(detail: AwardDetail): AwardRecord {
  const generatedId = detail.generated_unique_award_id?.trim();
  if (!generatedId) throw new Error("USAspending award detail is missing generated_unique_award_id");
  return {
    generatedId,
    internalId: detail.id,
    awardId: detail.piid,
    recipientName: detail.recipient?.recipient_name,
    recipientState: detail.recipient?.location?.state_code ?? detail.recipient?.location?.state_name,
    startDate: detail.period_of_performance?.start_date,
    endDate: detail.period_of_performance?.end_date,
    lastModifiedDate: detail.period_of_performance?.last_modified_date,
    awardAmount: detail.total_obligation,
    awardingAgency: detail.awarding_agency?.toptier_agency?.name,
    awardingSubAgency: detail.awarding_agency?.subtier_agency?.name,
    fundingAgency: detail.funding_agency?.toptier_agency?.name,
    fundingSubAgency: detail.funding_agency?.subtier_agency?.name,
    agencySlug: detail.awarding_agency?.toptier_agency?.slug,
    awardType: detail.type_description,
    awardTypeCode: detail.type,
    description: detail.description,
    raw: detail,
  };
}

function nativeStatus(record: AwardRecord): string {
  return normalized(record.awardType ?? record.awardTypeCode, 48) ?? "award";
}

function statusFromRecord(record: AwardRecord, now = new Date()): SubjectStatus {
  const start = record.startDate ? new Date(timestampFromDate(record.startDate)) : null;
  const end = record.endDate ? new Date(timestampFromDate(record.endDate)) : null;
  if (end && end.getTime() < now.getTime()) return "done";
  if (start && start.getTime() > now.getTime()) return "ready";
  return "in-progress";
}

function priorityFromRecord(record: AwardRecord): number {
  const amount = record.awardAmount ?? 0;
  if (amount >= 100_000_000) return 1;
  if (amount >= 10_000_000) return 2;
  return 3;
}

function formatAmount(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "unknown amount";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
}

function titleFromRecord(record: AwardRecord): string {
  const awardId = record.awardId ?? record.generatedId;
  const recipient = record.recipientName ?? "Unknown recipient";
  return `${awardId} - ${recipient}`;
}

function descriptionFromRecord(record: AwardRecord): string {
  const parts = [
    `${formatAmount(record.awardAmount)} obligated`,
    record.awardingAgency,
    record.awardingSubAgency,
    record.description,
  ].filter((value): value is string => Boolean(value && value.trim()));
  return parts.join(". ");
}

function labelsFromRecord(record: AwardRecord): string[] {
  const labels = new Set<string>(["usaspending", "federal-spending", "award", `status:${nativeStatus(record)}`]);
  const values: Array<[string, string | undefined]> = [
    ["agency", record.agencySlug ?? record.awardingAgency],
    ["subagency", record.awardingSubAgency],
    ["recipient", record.recipientName],
    ["state", record.recipientState],
    ["type", record.awardTypeCode ?? record.awardType ?? undefined],
  ];
  for (const [prefix, value] of values) {
    const slug = normalized(value, 48);
    if (slug) labels.add(`${prefix}:${slug}`);
  }
  const amount = record.awardAmount ?? 0;
  if (amount >= 100_000_000) labels.add("amount:100m-plus");
  else if (amount >= 10_000_000) labels.add("amount:10m-plus");
  else labels.add("amount:under-10m");
  return [...labels];
}

function subjectFromRecord(record: AwardRecord, fetchedAt = new Date().toISOString()): Subject {
  return {
    id: usaspendingAwardSubjectId(record),
    kind: SUBJECT_KIND,
    title: titleFromRecord(record),
    description: descriptionFromRecord(record),
    status: statusFromRecord(record),
    created_at: timestampFromDate(record.startDate, fetchedAt),
    updated_at: timestampFromDate(record.lastModifiedDate ?? record.endDate ?? record.startDate, fetchedAt),
    labels: labelsFromRecord(record),
    assignee: record.awardingAgency ?? "USAspending",
    url: `https://www.usaspending.gov/award/${encodeURIComponent(record.generatedId)}`,
    native_status: nativeStatus(record),
    priority: priorityFromRecord(record),
    custom: {
      generated_internal_id: record.generatedId,
      internal_id: record.internalId,
      award_id: record.awardId,
      recipient_name: record.recipientName,
      recipient_state: record.recipientState,
      start_date: record.startDate,
      end_date: record.endDate,
      last_modified_date: record.lastModifiedDate,
      award_amount: record.awardAmount,
      awarding_agency: record.awardingAgency,
      awarding_sub_agency: record.awardingSubAgency,
      funding_agency: record.fundingAgency,
      funding_sub_agency: record.fundingSubAgency,
      award_type: record.awardType,
      award_type_code: record.awardTypeCode,
      description: record.description,
      raw: record.raw,
    },
  };
}

function listLimit(params: SubjectListParams, fallback: number): number {
  const value = params.limit;
  if (value === undefined || !Number.isFinite(value) || value < 1) return fallback;
  return Math.min(Math.trunc(value), fallback);
}

function matchesConfiguredFilters(config: Config, record: AwardRecord): boolean {
  if (!record.generatedId) return false;
  if (!config.localQuery) return true;
  const needle = config.localQuery.toLowerCase();
  const haystack = [
    record.generatedId,
    record.awardId,
    record.recipientName,
    record.awardingAgency,
    record.awardingSubAgency,
    record.fundingAgency,
    record.fundingSubAgency,
    record.agencySlug,
    record.awardType,
    record.awardTypeCode,
    record.description,
    record.awardAmount,
  ].filter((value): value is string | number => value !== undefined && value !== null).join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, record: AwardRecord, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, record)) return false;
  const subject = subjectFromRecord(record);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((labelName) => labels.has(labelName))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((labelName) => labels.has(labelName))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

class UsaspendingAwardsClient {
  constructor(private readonly config: Config) {}

  async postJson<T>(path: string, body: unknown): Promise<T> {
    const response = await fetch(`${this.config.apiUrl}${path}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`,
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`USAspending API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async getJson<T>(path: string): Promise<T> {
    const response = await fetch(`${this.config.apiUrl}${path}`, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`USAspending API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async list(): Promise<AwardRecord[]> {
    const response = await this.postJson<SearchResponse>("/search/spending_by_award/", {
      filters: {
        time_period: [{ start_date: this.config.startDate, end_date: this.config.endDate }],
        award_type_codes: this.config.awardTypeCodes,
      },
      fields: ["Award ID", "Recipient Name", "Start Date", "End Date", "Award Amount", "Awarding Agency", "Awarding Sub Agency", "Award Type"],
      page: 1,
      limit: this.config.limit,
      sort: "Start Date",
      order: "desc",
    });
    return (response.results ?? []).map(recordFromSearch);
  }

  async get(generatedId: string): Promise<AwardRecord> {
    return recordFromDetail(await this.getJson<AwardDetail>(`/awards/${encodeURIComponent(generatedId)}/`));
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: UsaspendingAwardsClient; config: Config } | null = null;
  const runtime = (): { client: UsaspendingAwardsClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new UsaspendingAwardsClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const records = await client.list();
      return {
        subjects: records
          .filter((record) => matchesFilters(config, record, params))
          .map((record) => subjectFromRecord(record))
          .slice(0, listLimit(params, config.limit)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client } = runtime();
      return subjectFromRecord(await client.get(parseUsaspendingAwardSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["award", "delivery-order", "definitive-contract", "grant"],
        status_dispatch_hints: [
          { native_status: "award", status: "in-progress" },
          { native_status: "delivery-order", status: "in-progress" },
        ],
        custom_fields: ["generated_internal_id", "internal_id", "award_id", "recipient_name", "recipient_state", "start_date", "end_date", "last_modified_date", "award_amount", "awarding_agency", "awarding_sub_agency", "funding_agency", "funding_sub_agency", "award_type", "award_type_code", "description", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  UsaspendingAwardsClient,
  defaultEndDate,
  defaultStartDate,
  descriptionFromRecord,
  formatAmount,
  labelsFromRecord,
  listLimit,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  normalizeAwardTypeCodes,
  parseUsaspendingAwardSubjectId,
  priorityFromRecord,
  recordFromDetail,
  recordFromSearch,
  statusFromRecord,
  subjectFromRecord,
  timestampFromDate,
  titleFromRecord,
  usaspendingAwardSubjectId,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "USAspending awards subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "USASPENDING_AWARDS_API_URL", description: `Optional USAspending API base URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "USASPENDING_AWARDS_TYPE_CODES", description: `Optional comma-separated award type codes. Defaults to ${DEFAULT_AWARD_TYPE_CODES}.`, required: false },
    { name: "USASPENDING_AWARDS_START_DATE", description: "Optional search start date formatted YYYY-MM-DD. Defaults to 365 days ago.", required: false },
    { name: "USASPENDING_AWARDS_END_DATE", description: "Optional search end date formatted YYYY-MM-DD. Defaults to today.", required: false },
    { name: "USASPENDING_AWARDS_LOCAL_QUERY", description: "Optional local text query applied to award rows after fetch.", required: false },
    { name: "USASPENDING_AWARDS_LIMIT", description: "Optional maximum award row count from 1 to 100. Defaults to 20.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
