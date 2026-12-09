// Native browser parser avoids Node-only DOM dependencies ([VIT-7](../tickets/VIT-7.md)).
export const parseHTML = (text) =>
  new DOMParser().parseFromString(text, "text/html");
