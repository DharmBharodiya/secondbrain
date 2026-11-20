interface Window {
  twttr?: { widgets: { load: (element: HTMLElement | null) => void } };
  instgrm?: { Embeds: { process: () => void } };
}
