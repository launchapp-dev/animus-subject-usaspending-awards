import { describe, expect, it } from "vitest";
import {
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
} from "./index";

const config = {
  apiUrl: "https://api.usaspending.gov/api/v2",
  awardTypeCodes: ["A", "B", "C", "D"],
  startDate: "2025-05-30",
  endDate: "2026-05-30",
  limit: 20,
};

const searchRow = {
  internal_id: 298652718,
  "Award ID": "FA945323F0006",
  "Recipient Name": "UTAH STATE UNIVERSITY SPACE DYNAMICS LABORATORY",
  "Start Date": "2032-09-29",
  "End Date": "2030-09-30",
  "Award Amount": 25718409.54,
  "Awarding Agency": "Department of Defense",
  "Awarding Sub Agency": "Department of the Air Force",
  "Award Type": null,
  awarding_agency_id: 1173,
  agency_slug: "department-of-defense",
  generated_internal_id: "CONT_AWD_FA945323F0006_9700_FA945322D0005_9700",
};

const detail = {
  id: 298652718,
  generated_unique_award_id: "CONT_AWD_FA945323F0006_9700_FA945322D0005_9700",
  piid: "FA945323F0006",
  type: "C",
  type_description: "DELIVERY ORDER",
  total_obligation: 25718409.54,
  description: "Precision atomic clocks",
  recipient: {
    recipient_name: "UTAH STATE UNIVERSITY SPACE DYNAMICS LABORATORY",
    location: { state_code: "UT" },
  },
  awarding_agency: {
    toptier_agency: { name: "Department of Defense", slug: "department-of-defense" },
    subtier_agency: { name: "Department of the Air Force" },
  },
  funding_agency: {
    toptier_agency: { name: "Department of Defense" },
    subtier_agency: { name: "Department of the Air Force" },
  },
  period_of_performance: {
    start_date: "2032-09-29",
    end_date: "2030-09-30",
    last_modified_date: "2026-02-19",
  },
};

describe("USAspending award helpers", () => {
  it("normalizes rows and builds ids", () => {
    const record = recordFromSearch(searchRow);
    expect(record.generatedId).toBe("CONT_AWD_FA945323F0006_9700_FA945322D0005_9700");
    expect(usaspendingAwardSubjectId(record)).toBe("usaspending.award:CONT_AWD_FA945323F0006_9700_FA945322D0005_9700");
    expect(parseUsaspendingAwardSubjectId("usaspending.award:CONT_AWD_FA945323F0006_9700_FA945322D0005_9700")).toBe("CONT_AWD_FA945323F0006_9700_FA945322D0005_9700");
  });

  it("maps detail records to subjects", () => {
    const record = recordFromDetail(detail);
    const subject = subjectFromRecord(record, "2026-05-30T00:00:00.000Z");
    expect(subject.kind).toBe("usaspending.award");
    expect(subject.title).toContain("FA945323F0006");
    expect(subject.status).toBe("ready");
    expect(subject.native_status).toBe("delivery-order");
    expect(subject.priority).toBe(2);
    expect(subject.custom?.recipient_state).toBe("UT");
  });

  it("formats dates, amounts, status, and priority", () => {
    const record = recordFromDetail(detail);
    expect(timestampFromDate("2026-02-19")).toBe("2026-02-19T00:00:00.000Z");
    expect(defaultStartDate(new Date("2026-05-30T00:00:00.000Z"))).toBe("2025-05-30");
    expect(defaultEndDate(new Date("2026-05-30T00:00:00.000Z"))).toBe("2026-05-30");
    expect(formatAmount(25718409.54)).toBe("$25,718,410");
    expect(nativeStatus(record)).toBe("delivery-order");
    expect(statusFromRecord({ ...record, startDate: "2020-01-01", endDate: "2020-12-31" }, new Date("2026-05-30T00:00:00.000Z"))).toBe("done");
    expect(priorityFromRecord({ ...record, awardAmount: 150_000_000 })).toBe(1);
    expect(titleFromRecord(record)).toContain("UTAH STATE");
    expect(descriptionFromRecord(record)).toContain("Department of Defense");
  });

  it("labels and filters records", () => {
    const record = recordFromDetail(detail);
    expect(labelsFromRecord(record)).toContain("agency:department-of-defense");
    expect(matchesConfiguredFilters({ ...config, localQuery: "atomic" }, record)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, localQuery: "agriculture" }, record)).toBe(false);
    expect(matchesFilters(config, record, { labels_all: ["usaspending", "amount:10m-plus"] })).toBe(true);
    expect(matchesFilters(config, record, { status: ["done"] })).toBe(false);
    expect(listLimit({ limit: 2 }, 20)).toBe(2);
    expect(listLimit({ limit: 500 }, 20)).toBe(20);
  });

  it("normalizes award type codes", () => {
    expect(normalizeAwardTypeCodes("A,B,A")).toEqual(["A", "B"]);
    expect(normalizeAwardTypeCodes("")).toEqual(["A", "B", "C", "D"]);
  });
});
