// Build-time DOM parser ([VIT-7](../tickets/VIT-7.md)).
import { DOMParser } from "linkedom";
export const parseHTML = (text) =>
  new DOMParser().parseFromString(text, "text/html");
