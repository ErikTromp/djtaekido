/*
 * ─────────────────────────────────────────────────────────────
 *  DJ TAEKIDO — SITE SETTINGS
 *  This is the only file you need to edit.
 * ─────────────────────────────────────────────────────────────
 */
window.TAEKIDO = {
  // The music. Put the MP3s in site/assets/showcase/ and list them here,
  // newest first. Only "title" and "file" are required.
  //   cover: optional square image, e.g. "assets/showcase/tropical.jpg"
  //   genre: optional label shown under the title
  tracks: [
    { title: "Xmas Upbeat (WIP)",         file: "assets/showcase/Xmas_upbeat_WIP.mp3", genre: "Work in progress" },
    { title: "Sky Full of Stars (Remix)", file: "assets/showcase/Sky_full_of_stars_remix.mp3" },
    { title: "Tropical EDM",              file: "assets/showcase/Tropical_EDM.mp3" },
  ],

  // Which track plays first (its title or file name). After it, the list
  // continues in order. Leave empty ("") to start with the top track.
  startTrack: "Tropical EDM",

  // Start playing as soon as the visitor taps "Drop the beat",
  // then keep going to the next track automatically.
  autoplay: true,

  // Go back to the first track after the last one finishes.
  loop: true,

  // Play tracks in random order.
  shuffle: false,

  // Show the "Drop the beat" welcome screen. Browsers only allow
  // music to start after a tap or click, so this screen makes autoplay work.
  showIntro: true,

  // Optional. Leave empty ("") to hide the button.
  contactEmail: "",          // e.g. a parent's address for bookings
};
