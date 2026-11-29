// Task 18 — the English dictionary. This is the canonical shape: es.ts and
// pt.ts are each written `satisfies typeof en` (see index.ts), so this file
// is the single source of truth for which keys exist and what parameters a
// parameterized message takes. Namespaced flat-ish object (login.*,
// letters.*, ...) per component/pane, not one giant flat key list — mirrors
// the app's own component tree so a translator (or a future contributor)
// can find "the letters compose sheet's strings" by scanning one property
// instead of grepping.
//
// Two kinds of values:
//   - a plain string: never interpolated, drop-in replacement for the old
//     literal.
//   - a function `(p: {...}) => string`: a WHOLE parameterized/gendered
//     message. Per the task brief, these are never split into
//     word-by-word template pieces — es.ts/pt.ts each own the full
//     sentence and can reorder words, add/drop agreement, etc. freely.
//
// Never-translated strings (README §Interactions "i18n" + task brief):
// "contigo desde", the gendered "bienvenido/a, {name}" greeting itself, and
// the brand wordmark "CONTIGO". Each of the three dicts repeats the exact
// same literal for these — not "shared" via a single constant re-exported
// three times — so es.ts/pt.ts read as genuinely complete, standalone
// dictionaries (a translator diffing the three files sees the intentional
// repeat right there, instead of having to go find where a cross-file
// constant lives to confirm nothing was missed).
import type { Gender } from '../safe';
import { MONTHS } from '../dates';

/** "his"/"her"-style gendered word, EN's own grammar — es.ts/pt.ts do NOT
 *  reuse this signature verbatim; they take the same `Gender` input but
 *  return whatever their own grammar needs (often nothing, since e.g.
 *  Spanish "su" is gender-neutral for a possessive). */
function possessive(g: Gender): string {
  return g === 'f' ? 'her' : 'his';
}

export const en = {
  brand: {
    // Never translated (task brief) — the wordmark itself.
    name: 'CONTIGO',
  },

  login: {
    subtitle: 'say the words',
    phraseAriaLabel: 'your phrase',
    phrasePlaceholder: 'your phrase',
    submit: 'ENTER',
    errorWrong: (p: { attemptsLeft: number }) => `that's not the phrase · ${p.attemptsLeft} tries left`,
    errorRateLimited: (p: { minutes: number }) => `too many tries · wait ${p.minutes} min`,
    errorNetwork: "can't reach the app · try again",
    helperLine1: 'just one phrase — no usernames',
    helperLine2: 'the app knows who you are',
    // Never translated (README §Interactions "i18n" / task brief) — the
    // gendered greeting is design copy, identical in all three dicts.
    welcomeGreeting: (p: { name: string; gender: Gender }) =>
      `${p.gender === 'm' ? 'bienvenido' : 'bienvenida'}, ${p.name}`,
    welcomeSubtitle: 'good to see you · opening…',
  },

  nav: {
    home: 'Home',
    memories: 'Memories',
    letters: 'Letters',
    bucket: 'Bucket list',
    songs: 'Songs',
  },

  header: {
    profileLabel: 'profile',
    sectionsAriaLabel: 'sections',
    togetherChip: (p: { days: number }) => `together · ${p.days} days`,
  },

  fab: {
    writeLetterAria: 'write a letter',
    addAria: 'add',
  },

  home: {
    // Never translated (README §Interactions "i18n" / mockup #3g preferences
    // note) — "contigo desde" itself never changes; only the date after it
    // follows the locale's month abbreviation.
    sinceLabel: (p: { date: string }) => `contigo desde · ${p.date}`,
    years: 'years',
    months: 'months',
    days: 'days',
    tileDays: 'days',
    tileHours: 'hours',
    tileMinutes: 'minutes',
    tileSeconds: 'seconds',
    // Analogy lines — numeric formulas live in src/lib/dates.ts
    // (analogyNumbers()); only the copy lives here. Rotates every 15s
    // (owner addendum) via CounterCard's analogyTickIndex(now, count).
    analogyMoons: (p: { n: string }) => `you've seen ≈ ${p.n} full moons together`,
    analogyHeartbeats: (p: { n: string }) => `your hearts have beaten together ≈ ${p.n} million times`,
    analogyIss: (p: { n: string }) => `the ISS circled the earth ≈ ${p.n} times since you two began`,
    analogySunTrip: (p: { n: string }) => `together you've traveled ≈ ${p.n} million km around the Sun`,
    analogyVoyager: (p: { n: string }) => `Voyager 1 has drifted ≈ ${p.n} million km deeper into space since you met`,
    analogySunrises: (p: { n: string }) => `you've watched ≈ ${p.n} sunrises together`,
    swipeHint: 'swipe left for memories →',
    letterOpenedTodayTitle: 'a letter opened today',
    letterOpenedTodaySub: 'read it →',
    reunionLabel: 'reunion',
    reunionUnset: 'set in profile',
    anniversaryLabel: 'anniversary',
    anniversaryLine: (p: { n: number }) => `→ ${p.n} years`,
    // "It's N° warmer where he/she is."
    warmerLine: (p: { diff: number; gender: Gender }) => `It's ${p.diff}° warmer where ${p.gender === 'f' ? 'she' : 'he'} is.`,
  },

  // Task 19 — birthday/anniversary celebration mode (design #8c "birthday
  // mode" + the owner-designed anniversary equivalent, no mockup). Both
  // are derived, day-granularity state (src/lib/dates.ts's
  // findBirthdayCelebrant/isMonthDayToday/anniversaryYearsToday) rendered
  // by src/components/home/Celebration.svelte inside Header.svelte — never
  // a stored flag, so there's nothing to turn off; it just stops matching
  // tomorrow.
  celebration: {
    // #8c literal: "it's {name}'s day" — the celebrant's name carries the
    // whole sentence, no gendered word needed in English.
    birthdayTitle: (p: { name: string }) => `it's ${p.name}'s day`,
    // #8c shows "25 today · her 3rd birthday with you"; this port keeps
    // just the age half (the "Nth with you" half needs its own together-
    // since arithmetic the task brief didn't ask for, and risks reading
    // oddly once it disagrees with the mockup's own inconsistent demo
    // numbers) — still the same "today" beat the mockup leads with.
    birthdaySubtitle: (p: { age: number }) => `${p.age} today`,
    // Owner design (no mockup) — README addendum: "N years today" (N =
    // full years since couple.togetherSinceUtc, anniversaryYearsToday()).
    anniversaryTitle: (p: { years: number }) => (p.years === 1 ? `1 year today` : `${p.years} years today`),
    // #8c literal, shared by both modes — the confetti/hero auto-reverts
    // at the next local midnight (no explicit toggle to look for).
    footerNote: 'back to normal tomorrow — the confetti knows when to leave',
  },

  milestones: {
    header: 'our milestones',
    together: 'Together',
    engaged: 'Engaged',
    married: 'Married',
    soon: 'soon',
    editDateAria: 'edit date',
    closeAria: 'close',
    cancel: 'cancel',
    save: 'save',
    saving: 'saving…',
    togetherNote: 'set when your story began — change it in profile.',
    noWordsYet: 'no words yet — tap "edit words" to add them.',
    changePhoto: 'change photo',
    addPhoto: 'add photo',
    uploading: 'uploading…',
    editWords: 'edit words',
    wordsPlaceholder: 'write a few words about this day…',
    whenDidItHappen: 'when did it happen?',
    dateFieldLabel: 'date',
    wordsFieldLabelOptional: 'words (optional)',
    photoFieldLabelOptional: 'photo (optional)',
    removePhotoAria: 'remove photo',
    lightItUp: 'light it up',
    lightingItUp: 'lighting it up…',
    pickValidDate: 'pick a valid date',
    pickADate: 'pick a date',
    couldNotSaveTryAgain: 'could not save — try again',
    networkErrorTryAgain: 'network error — try again',
    photoFailedToUpload: 'photo failed to upload',
    couldNotSavePhoto: 'could not save the new photo',
    discardConfirm: 'discard this — nothing will be saved?',
    modalAriaLabel: (p: { label: string }) => `${p.label} milestone`,
  },

  letters: {
    title: 'Letters',
    newLink: '+ new',
    loadError: "couldn't load your letters — check your connection.",
    retry: 'try again',
    emptyEyebrow: 'LETTERS · EMPTY',
    emptyTitle: 'nothing sealed yet',
    emptySub: (p: { gender: Gender; days: number }) =>
      `write the first one now — future you will thank you. ${possessive(p.gender)} birthday is in ${p.days} day${p.days === 1 ? '' : 's'}.`,
    emptyCta: 'WRITE THE FIRST LETTER',
    sealedSectionLabel: (p: { n: number }) => `SEALED · ${p.n}`,
    openedSectionLabel: (p: { n: number }) => `OPENED · ${p.n}`,
    sealedCaption: 'sealed means sealed — tap one and it just shakes its head',
    rowError: "couldn't open that letter — tap it to try again",
    fromLabel: (p: { name: string }) => `from ${p.name}`,
    you: 'you',
    photoCount: (p: { n: number }) => `${p.n} photo${p.n === 1 ? '' : 's'} inside`,
    sealedAriaLabel: (p: { title: string; daysLeft: number; opensOn: string }) =>
      `${p.title}, sealed, ${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'} left, opens ${p.opensOn}`,
    openingNow: "it's time — opening…",
    itsTimeOpen: (p: { gender: Gender; isMe: boolean }) => `it's time — open ${p.isMe ? 'your' : possessive(p.gender)} letter`,
    sealedToday: 'sealed today',
    sealedDaysAgo: (p: { n: number }) => `sealed ${p.n} day${p.n === 1 ? '' : 's'} ago`,
    unreadSuffix: ', unread letters',

    compose: {
      title: 'New letter',
      cancel: 'cancel',
      titleFieldLabel: 'title',
      titlePlaceholder: 'for your birthday',
      wordsFieldLabel: 'your words',
      wordsPlaceholder: "mi amor — if you're reading this…",
      attachPhotoLabel: 'photo',
      removePhotoAria: 'remove photo',
      attachPhotoAria: 'attach a photo',
      opensOnLabel: 'opens on',
      birthdayShortcut: (p: { gender: Gender }) => `${possessive(p.gender)} birthday`,
      reunionShortcut: 'reunion',
      pickDateShortcut: 'pick date',
      pickADateAria: 'pick a date',
      sealBtn: (p: { until: string | null }) => `seal ${p.until ? `until ${p.until}` : ''} 🔒`,
      sealHint: 'once sealed, not even you can peek',
      discardConfirm: "discard this letter? once you leave, it's gone.",
      sealedTitle: (p: { date: string }) => `sealed until ${p.date}`,
      opensInDays: (p: { n: number }) => `opens in ${p.n}d`,
      errors: {
        invalid_title: 'give it a title',
        invalid_body: 'write a few words first',
        invalid_opens_at: 'pick a date in the future',
        invalid_photos: "a photo didn't attach correctly — remove and retry",
        malformed_json: 'something went wrong — try again',
        internal_error: 'something went wrong on our end — try again',
        default: 'could not seal the letter — try again',
      },
      photoUploadFailed: 'a photo failed to upload',
      photoUploadFailedNetwork: 'a photo failed to upload — check your connection',
    },

    // Changing a sealed letter's opening date (Reschedule.svelte) — only
    // offered to the partner who wrote the letter.
    reschedule: {
      title: 'Change opening date',
      changeAria: (p: { date: string }) => `change opening date, currently ${p.date}`,
      currentlyOpens: (p: { date: string }) => `currently opens ${p.date}`,
      newDateLabel: 'new opening date',
      hint: 'it stays sealed — only the day it opens moves',
      save: 'save new date',
      saving: 'saving…',
      cancel: 'cancel',
      errors: {
        invalid_opens_at: 'pick a date in the future',
        already_open: 'this letter has already opened',
        not_sender: 'only the one who wrote it can change its date',
        not_found: 'this letter no longer exists',
        default: 'could not change the date — try again',
      },
    },
  },

  // Shared, non-namespaced strings any component may reach for (generic
  // network/save failures that don't need per-feature copy).
  common: {
    networkError: 'network error — try again',
    cancel: 'cancel',
    save: 'save',
    saving: 'saving…',
    close: 'close',
    retry: 'try again',
    couldNotSaveTryAgain: 'could not save — try again',
    somethingWentWrongTryAgain: 'something went wrong — try again',
    somethingWentWrongOnOurEnd: 'something went wrong on our end — try again',
  },

  memories: {
    title: 'Memories',
    monthPhotoCount: (p: { n: number }) => `${p.n} photo${p.n === 1 ? '' : 's'}`,
    flashbackEyebrow: (p: { date: string }) => `ONE DAY LIKE TODAY · ${p.date}`,
    flashbackFallback: 'a memory from this day',
    openMemoryAria: 'open memory',
    loadError: "couldn't load your memories — check your connection.",
    emptyTitle: 'no memories here yet',
    // i18n: whole parameterized sentence (Task 18), like Letters.svelte's emptySub.
    emptySub: (p: { totDays: number }) =>
      `but you already have ${p.totDays} day${p.totDays === 1 ? '' : 's'} of them out there. start with your favorite.`,
    emptyCta: 'ADD YOUR FIRST MEMORY',
    emptyHint: 'old photos welcome — the date comes from the photo',
    allChip: 'all',
    addMemoryCta: '+ add memory',
    // Full (not 3-letter) month names for group headers, e.g. "July 2026".
    // Kept separate from the shared `months` abbreviation array (different
    // formatting need, same reason CounterCard/CountdownCards' dd formats
    // stay independent of this one).
    monthsFull: [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ],
  },

  memoryDetail: {
    errors: {
      invalid_taken_on: 'pick a valid date',
      invalid_place: "that place didn't save right — try again",
      invalid_caption: "those words didn't save right — try again",
      invalid_visit_tag: "that tag didn't save right — try again",
      invalid_body: 'something went wrong — try again',
      malformed_json: 'something went wrong — try again',
      not_found: 'this memory is gone — refresh and try again',
      default: 'could not save — try again',
    },
    networkError: 'network error — try again',
    deleteConfirm: 'delete this memory? the photo goes with it — this cannot be undone.',
    deleteError: 'could not delete — try again',
    backAria: 'back',
    // GPS-place task: the place line becomes an external maps link when a
    // place or coordinates exist (see MemoryDetail.svelte's `mapsHref`).
    openInMapsAria: 'open in maps',
    addedByDate: (p: { name: string; date: string }) => `added by ${p.name} · ${p.date}`,
    edit: 'edit',
    deleting: 'deleting…',
    delete: 'delete',
    takenOnLabel: 'taken on',
    placeLabel: 'place',
    placePlaceholder: 'Lisbon',
    wordsLabel: 'words',
    visitTagLabel: 'visit tag',
    visitTagPlaceholder: "lisbon jul '26",
    cancel: 'cancel',
    saving: 'saving…',
    save: 'save',
    you: 'you',
  },

  addMemory: {
    uploadErrors: {
      too_large: "that photo's too big",
      unsupported_type: "that file type isn't supported",
      heic_unsupported: "can't read this HEIC photo — try JPEG",
      invalid_body: 'upload failed',
      upload_failed: 'upload failed',
      default: 'upload failed',
    },
    submitErrors: {
      invalid_key: "that photo didn't attach correctly — remove and retry",
      invalid_thumb_key: "that photo didn't attach correctly — remove and retry",
      invalid_taken_on: 'pick a valid date',
      invalid_place: 'check the place field',
      invalid_caption: 'check the words field',
      invalid_visit_tag: 'check the visit tag field',
      malformed_json: 'something went wrong — try again',
      internal_error: 'something went wrong on our end — try again',
      default: 'could not save — try again',
    },
    cantReachApp: "can't reach the app — check your connection",
    discardConfirm: 'discard this memory?',
    networkError: 'network error — try again',
    newMemoryAria: 'new memory',
    title: 'New memory',
    cancel: 'cancel',
    removePhotoAria: 'remove photo',
    photoLabel: 'photo',
    pickPhotoAria: 'pick a photo',
    retry: 'retry',
    takenOnLabel: 'taken on',
    placeLabel: 'place',
    placePlaceholder: 'Lisbon',
    // GPS-place task: same "from photo ✓" badge string as checkOff's date
    // prefill (src/components/bucket/CheckOff.svelte), reused here for the
    // place field's own EXIF-GPS -> geocode prefill.
    fromPhotoCheck: 'from photo ✓',
    wordsLabel: 'words',
    wordsPlaceholder: 'golden hour by the Douro…',
    visitTagLabel: 'visit tag',
    visitTagPlaceholder: "lisbon jul '26",
    saving: 'saving…',
    submit: 'ADD MEMORY',
  },

  songs: {
    addedWordYou: 'you',
    addedWordOther: (p: { gender: Gender }): string => (p.gender === 'f' ? 'she' : 'he'),
    pinError: "couldn't pin that song — try again",
    deleteConfirm: 'delete this song? this cannot be undone.',
    deleteError: "couldn't delete that song — try again",
    title: 'Songs',
    addSongCta: '+ add a song',
    loadError: "couldn't load your songs — check your connection.",
    retry: 'try again',
    emptyEyebrow: 'SONGS · EMPTY',
    emptyTitle: 'no songs yet',
    emptySub: 'paste any link that reminds you of each other — the first one becomes a start.',
    emptyCta: 'ADD THE FIRST SONG',
    ourSong: 'OUR SONG',
    addedLine: (p: { who: string; date: string }) => `${p.who} added · ${p.date}`,
    spotifyEmbedCaption: 'spotify embed · 30s preview, full song with premium login',
    openInSpotify: 'open in Spotify',
    pinning: 'pinning…',
    pinAsOurSong: 'pin as our song',
    deleting: 'deleting…',
    delete: 'delete',
  },

  addSong: {
    resolveErrors: {
      invalid_url: 'that doesn\'t look like a Spotify link — paste a track or playlist URL',
      resolve_failed: "couldn't fetch a preview for that link — you can still fill it in below",
      malformed_json: 'something went wrong — try again',
      default: 'something went wrong — try again',
    },
    submitErrors: {
      invalid_url: "that link isn't valid anymore — check it and try again",
      invalid_title: 'give it a title',
      invalid_artist: 'check the artist field',
      invalid_thumbnail_url: 'something went wrong with the thumbnail — try again',
      invalid_note: 'check the note field',
      malformed_json: 'something went wrong — try again',
      internal_error: 'something went wrong on our end — try again',
      default: 'could not save — try again',
    },
    discardConfirm: 'discard this song?',
    networkError: 'network error — try again',
    addAria: 'add a song',
    title: 'Add a song',
    cancel: 'cancel',
    pasteLinkLabel: 'paste a link',
    linkPlaceholder: 'https://open.spotify.com/track/…',
    lookingItUp: 'looking it up…',
    titlePlaceholder: 'song title',
    artistPlaceholder: 'artist',
    foundCheck: 'found ✓',
    whyOursLabel: 'why is it ours?',
    notePlaceholder: 'you hummed it the whole last morning in Lisbon',
    submitting: 'adding…',
    submit: 'ADD TO OUR SONGS',
  },

  bucket: {
    addedByYou: 'you',
    addedByThem: 'them',
    title: 'Bucket list',
    doneOfTotal: (p: { done: number; total: number }) => ` · ${p.done} of ${p.total} done`,
    addDreamCta: '+ add a dream',
    loadError: "couldn't load your bucket list — check your connection.",
    retry: 'try again',
    emptyEyebrow: 'BUCKET LIST · EMPTY',
    emptyTitle: 'no dreams yet',
    emptySub: 'start with something small you want to do together — the list fills itself in.',
    emptyCta: 'ADD YOUR FIRST DREAM',
    nextReunion: 'NEXT REUNION',
    someday: 'SOMEDAY',
    doneTogether: (p: { n: number }) => `DONE TOGETHER · ${p.n}`,
    closeAria: 'close',
    addedBy: (p: { name: string }) => `added by ${p.name}`,
  },

  checkOff: {
    uploadErrors: {
      too_large: "that photo's too big",
      unsupported_type: "that file type isn't supported",
      heic_unsupported: "can't read this HEIC photo — try JPEG",
      invalid_body: 'upload failed',
      upload_failed: 'upload failed',
      default: 'upload failed',
    },
    submitErrors: {
      invalid_key: "that photo didn't attach correctly — remove and retry",
      invalid_thumb_key: "that photo didn't attach correctly — remove and retry",
      invalid_done_on: 'pick a valid date',
      // GPS-place task: the place field validation error, mirrors
      // addMemory.submitErrors.invalid_place.
      invalid_place: 'check the place field',
      already_done: 'this one was already checked off',
      not_found: 'this dream no longer exists',
      malformed_json: 'something went wrong — try again',
      internal_error: 'something went wrong on our end — try again',
      default: 'could not save — try again',
    },
    cantReachApp: "can't reach the app — check your connection",
    discardConfirm: 'discard this proof photo?',
    networkError: 'network error — try again',
    removeConfirm: 'remove this dream from your bucket list? this cannot be undone.',
    removeError: 'could not remove — try again',
    checkOffAria: (p: { title: string }) => `check off ${p.title}`,
    doneKeepProof: 'you did it. keep the proof.',
    removePhotoAria: 'remove photo',
    addPhotoOfMorning: 'add the photo of that morning',
    alsoLandsInMemories: 'it also lands in memories',
    pickProofAria: 'pick a proof photo',
    retry: 'retry',
    whenDidItHappen: 'when did it happen?',
    fromPhotoCheck: 'from photo ✓',
    whenDidItHappenAria: 'when did it happen',
    fromPhotoHint: "prefilled from the photo's date — tap to change if it's off",
    tapToSetDate: 'tap to set the date',
    // GPS-place task: the invented place field's own label/placeholder —
    // see CheckOff.svelte's header comment.
    placeLabel: 'place',
    placePlaceholder: 'Lisbon',
    later: 'later',
    saving: 'saving…',
    doneCta: 'done ✓',
    removing: 'removing…',
    removeDream: 'remove this dream',
  },

  addBucket: {
    submitErrors: {
      invalid_title: 'give it a title',
      invalid_grp: 'something went wrong — try again',
      malformed_json: 'something went wrong — try again',
      internal_error: 'something went wrong on our end — try again',
      default: 'could not save — try again',
    },
    discardConfirm: 'discard this dream?',
    networkError: 'network error — try again',
    addAria: 'add a dream',
    title: 'Add a dream',
    cancel: 'cancel',
    whatsTheDreamLabel: "what's the dream?",
    dreamPlaceholder: 'sunrise at the Douro together',
    whenLabel: 'when',
    whenAria: 'when',
    nextReunionOption: 'next reunion',
    somedayOption: 'someday',
    submitting: 'adding…',
    submit: 'ADD TO THE LIST',
  },

  // Setup wizard (pre-authentication: no partner/lang exists yet — always
  // rendered from the English dict, "English default" per README, see
  // Wizard.svelte's own header comment for why it no longer mixes
  // English/Spanish per-step the way the source mockups did). es.ts/pt.ts
  // still translate this namespace for shape parity (satisfies typeof en)
  // and in case a future owner-only "set up in my language" toggle wants
  // it, even though the running app never selects anything but `en` here
  // today.
  wizard: {
    fieldErrors: {
      required: 'required',
      invalid_date: "that date doesn't look right",
      invalid_time: "that time doesn't look right",
      not_past: 'must be in the past',
      invalid_range: "that number's out of range",
      invalid_tz: "not a recognized timezone (try e.g. 'Europe/Lisbon')",
      invalid_enum: 'pick one',
      too_short: 'at least 4 characters',
      mismatch: "phrases don't match",
      invalid_avatar: "that photo didn't attach correctly — remove and retry",
    },
    samePassphrase: (p: { otherName: string }) => `must be different from ${p.otherName || 'the other partner'}'s phrase`,
    validationFailed: 'something didn\'t check out — see the fields above',
    couldNotSaveSetup: "couldn't save setup — try again",
    cantReachApp: "can't reach the app — check your connection",

    step1OfLabel: (p: { n: number }) => `step ${p.n} of 3`,
    step1Title: 'when did it begin?',
    step1Sub: 'the exact moment — it becomes your counter.',
    togetherSinceLabel: 'together since',
    togetherSinceTimeAria: 'together since — time',
    whereWasItLabel: 'where was it?',
    anchorTzPlaceholder: 'e.g. Europe/Berlin',
    togetherSinceSummary: (p: { date: string; time: string; tzAbbrev: string }) =>
      `so ${p.date} · ${p.time} means ${p.tzAbbrev} — anniversaries and the day count follow that clock, and you both see the same numbers.`,
    nextReunionLabel: 'next reunion',
    optional: '(optional)',
    continue: 'CONTINUE →',

    step2Title: 'about you',
    step2Sub: 'your photo becomes your place on the map',
    nameLabel: 'name',
    birthdayLabel: 'birthday',
    currentCityLabel: 'current city',
    cityPlaceholderHim: 'e.g. Lisbon',
    cityHint: 'your city sets your time and your place on the map — if you move, change it in your profile.',
    tzPlaceholderHim: 'e.g. Europe/Lisbon',
    howWeSpeakToHim: 'how we speak to you',
    genderHe: 'él · he',
    genderShe: 'ella · she',
    yourPhraseLabel: 'your phrase',
    hidePhraseAria: 'hide phrase',
    showPhraseAria: 'show phrase',
    hide: 'hide',
    show: 'show',
    confirmPhraseAria: 'confirm your phrase',
    phraseHint: "a phrase, not a password — a date, a joke only you two share.",
    back: '← back',

    step3Title: (p: { n: number }) => `step ${p.n} of 3`,
    aboutHer: (p: { name: string }) => `about ${p.name || '…'}`,
    herHalfOfEverything: 'her half of everything',
    cityPlaceholderHer: 'e.g. Berlin',
    tzPlaceholderHer: 'e.g. Europe/Berlin',
    howWeSpeakToHer: 'how we speak to her',
    herPhraseLabel: 'her phrase',
    surprisePrompt: 'SETTING UP AS A SURPRISE?',
    surpriseBody:
      "use a placeholder phrase — she picks her own in her profile after the reveal. it just can't match yours.",
    finish: 'FINISH →',
    saving: 'SAVING…',

    doneTitle: 'all set',
    doneCitiesDistance: (p: { cityA: string; cityB: string; km: string | null }) =>
      `${p.cityA} ⇄ ${p.cityB}${p.km ? ` · ${p.km} km` : ''}`,
    // Never translated (design copy, same family as CounterCard's "contigo
    // desde" — flagged by the extraction research as outside that file).
    doneSince: (p: { date: string }) => `contigo desde el ${p.date}`,
    anchorTzLabel: 'anchor timezone',
    openDashboard: 'OPEN DASHBOARD →',
  },

  avatarPicker: {
    errors: {
      too_large: "that photo's too big",
      unsupported_type: "that file type isn't supported",
      heic_unsupported: "can't read this HEIC photo — try JPEG",
      storage_unavailable: "storage isn't reachable — you can skip this for now",
      upload_failed: 'upload failed',
      default: 'upload failed',
    },
    cantReachApp: "can't reach the app — check your connection",
    changePhotoAria: (p: { name: string }) => `change ${p.name}'s photo`,
    addPhotoAria: (p: { name: string }) => `add ${p.name}'s photo`,
    photoAria: (p: { name: string }) => `${p.name}'s photo`,
    retry: 'retry',
  },

  // City search picker (owner ask: a bare city name doesn't say which
  // country it is in, and typing coordinates and a handwritten timezone
  // is weird UX) — shared between the setup
  // wizard's step 2/3 city fields and Profile's location editor
  // (src/components/CityPicker.svelte). Replaces the old per-namespace
  // wizard.latitudeLabel/longitudeLabel/timezoneLabel and
  // profile.locationDetailsToggle/latitudeLabel/longitudeLabel/timezoneLabel
  // keys (both callers rendered their own raw lat/lng/tz inputs before;
  // now CityPicker owns that fallback UI itself, behind its own "edit
  // manually" disclosure, so one namespace covers both call sites).
  cityPicker: {
    placeholder: 'search for a city…',
    noResults: 'no matches — try a different spelling, or edit manually below.',
    editManually: 'edit manually',
    latitudeLabel: 'latitude',
    longitudeLabel: 'longitude',
    timezoneLabel: 'timezone',
  },

  // Profile & preferences (Task 18, design #4b). No interactive mockup
  // exists beyond the static display card (tap targets are marked "›" with
  // no sub-screen shown) — the edit forms below are this task's own
  // house-style choice (inline row -> input + save/cancel, same idiom as
  // MilestoneDetail's date/words editing), not ported from a screen.
  profile: {
    back: 'back',
    changePhoto: 'change photo',
    withSince: (p: { name: string; date: string }) => `with ${p.name} since ${p.date}`,
    aboutYou: 'ABOUT YOU',
    birthday: 'Birthday',
    currentCity: 'Current city',
    howWeSpeak: 'How we speak to you',
    genderHe: 'él · he',
    genderShe: 'ella · she',
    yourPhrase: 'Your phrase',
    change: 'change',
    preferences: 'PREFERENCES',
    language: 'Language',
    us: 'US',
    togetherSince: 'Together since',
    nextReunion: 'Next reunion',
    edit: 'edit',
    unset: 'not set',
    anchorTimezone: 'Anchor timezone',
    signOut: 'sign out',
    signingOut: 'signing out…',

    nameLabel: 'name',
    cityLabel: 'current city',
    birthdayLabel: 'birthday',
    save: 'save',
    saving: 'saving…',
    cancel: 'cancel',

    passphraseChangeTitle: 'change your phrase',
    currentPhraseLabel: 'current phrase',
    newPhraseLabel: 'new phrase (4+ characters)',
    phraseSaved: 'phrase updated',
    passphraseErrors: {
      wrong_current: "that's not your current phrase",
      too_short: 'at least 4 characters',
      same_as_partner: "must be different from your partner's phrase",
      default: 'could not update your phrase — try again',
    },

    togetherSinceDateLabel: 'date',
    togetherSinceTimeLabel: 'time',
    nextReunionDateLabel: 'next reunion date',
    clearReunion: 'clear',

    saveError: 'could not save — try again',
    networkError: 'network error — try again',
    reload: 'reloading…',
  },

  site: {
    // Base.astro's <title>/og meta STAY English regardless of preference
    // (bots/tab title — documented in Base.astro's own comment); these
    // entries exist so es.ts/pt.ts still type-check with the same shape,
    // not because anything reads them for a non-English render.
    loginTitle: 'Contigo · login',
    setupTitle: 'Contigo · setup',
    homeTitle: 'Contigo',
    profileTitle: 'Contigo · profile',
    ogDescription: 'A private little universe for two.',
  },

  // Locale month abbreviations, lowercase 3-letter (dd formats per
  // mockups) — index 0 = January. EN reuses src/lib/dates.ts's MONTHS
  // (the original single home for this array) instead of a second literal
  // copy of the same 12 strings; es.ts/pt.ts define their own translated
  // arrays directly since they have no such shared literal to reuse.
  months: MONTHS,
};

export type Dict = typeof en;
