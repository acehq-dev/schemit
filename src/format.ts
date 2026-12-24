// SPDX-License-Identifier: Apache-2.0

export const uuidPattern =
  /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;

export const emailPattern =
  // oxlint-disable-next-line no-useless-escape -- Written JSON Schema shows this text.
  /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;

export const base64Pattern = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const leapDay =
  "(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29";
const longMonth = "(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])";
const shortMonth = "(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)";
const february = "(?:02)-(?:0[1-9]|1\\d|2[0-8])";
const day = `(?:${leapDay}|\\d{4}-(?:${longMonth}|${shortMonth}|${february}))`;
const minute = "(?:[01]\\d|2[0-3]):[0-5]\\d";
const second = ":[0-5]\\d(?:\\.\\d+)?";

export const datePattern = new RegExp(`^${day}$`);
export const datetimePattern = new RegExp(`^${day}T(?:${minute}${second}(?:Z))$`);

export const quoted = (text: string): string => text.replace(/[|\\{}()[\]^$+*?.]/g, "\\$&");
