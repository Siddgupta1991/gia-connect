import { passThroughMediaStore } from './mediaStore';

/** The web preview has no app folder. Picked files stay as browser blob urls for the session. */
export const deviceMediaStore = passThroughMediaStore;
