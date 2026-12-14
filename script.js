/* ============================================================
   The Video Store — script.js

   What this file does:
   1. Slides the theatre curtains open on a first visit.
   2. Looks up a movie title in the OMDb API and shows the
      poster, Rotten Tomatoes rating, and short description.
   3. Builds "where to buy it" buttons that open each retailer's
      own search page for that title, year, and disc format.
   ============================================================ */


/* ---------- Settings ---------- */

/*
 * The OMDb API key. It is visible to anyone who views the page
 * source — that is a deliberate choice for this site. The key is
 * on OMDb's free tier (1,000 lookups a day shared across all
 * visitors, personal/non-commercial use), so the worst case if
 * someone copies it is the daily limit running out early; the
 * fix then is to get a fresh key at omdbapi.com/apikey.aspx and
 * paste it here.
 */
const OMDB_API_KEY = "bfead93b";
const OMDB_URL = "https://www.omdbapi.com/";


/* ---------- Retailers ---------- */

/*
 * Each retailer gets a search URL pattern. "{q}" is replaced with
 * the encoded search text, e.g. "Ben-Hur 1959 DVD". These open
 * the store's own search results — direct product pages can't be
 * built from a title, because their URLs contain store-internal
 * product IDs.
 *
 * Patterns were tested live against the real store searches:
 * most on 2026-12-10, and Amazon, Target, and Kino Lorber by
 * click-through on 2026-12-13 (those three block automated
 * browsers). Shout! Factory used to be in the boutique list,
 * but its store moved to Gruv with no label-scoped title
 * search, so the button was removed on 2026-12-13 — Gruv's
 * search already covers Shout releases.
 */
const RETAILERS = [
  {
    group: "General Stores",
    stores: [
      // verified by click-through 2026-12-13
      { name: "Amazon",          url: "https://www.amazon.com/s?k={q}" },
      // verified 2026-12-10 (results mix in marketplace sellers)
      { name: "Walmart",         url: "https://www.walmart.com/search?q={q}" },
      // verified by click-through 2026-12-13
      { name: "Target",          url: "https://www.target.com/s?searchTerm={q}" },
      // verified 2026-12-09
      { name: "Barnes & Noble",  url: "https://www.barnesandnoble.com/search?q={q}" },
    ],
  },
  {
    group: "Disc Specialists",
    stores: [
      // verified 2026-12-10
      { name: "Gruv",            url: "https://gruv.com/search?q={q}" },
      { name: "DeepDiscount",    url: "https://www.deepdiscount.com/search?options%5Bprefix%5D=last&q={q}" },
      { name: "Hamilton Book",   url: "https://www.hamiltonbook.com/products/search?q={q}&cat_id=" },
      { name: "Bull Moose",      url: "https://www.bullmoose.com/search?q={q}&so=0&page=1" },
      { name: "DiabolikDVD",     url: "https://diabolikdvd.com/?s={q}" },
      { name: "OrbitDVD",        url: "https://www.orbitdvd.com/search?options%5Bprefix%5D=last&q={q}" },
    ],
  },
  {
    group: "Boutique Labels",
    stores: [
      // verified 2026-12-10 (own releases only)
      { name: "Criterion",       url: "https://www.criterion.com/search?q={q}" },
      { name: "Arrow Video",     url: "https://www.arrowvideo.com/search/?q={q}" },
      { name: "Vinegar Syndrome", url: "https://vinegarsyndrome.com/search?options%5Bprefix%5D=last&q={q}" },
      // verified by click-through 2026-12-13
      { name: "Kino Lorber",     url: "https://kinolorber.com/search?q={q}" },
    ],
  },
];

/*
 * The word added to the retailer search for each format button.
 * "4K" on its own matches TVs and cables, so the search says
 * "4K UHD" instead.
 */
const FORMAT_SEARCH_TERMS = {
  "DVD": "DVD",
  "Blu-ray": "Blu-ray",
  "4K": "4K UHD",
};


/* ---------- Page elements ---------- */

const searchFrame    = document.querySelector(".search-frame");
const searchForm     = document.getElementById("search-form");
const titleInput     = document.getElementById("title-input");
const yearInput      = document.getElementById("year-input");
const searchButton   = document.getElementById("search-button");
const searchStatus   = document.getElementById("search-status");

const resultFrame    = document.getElementById("result");
const posterImg      = document.getElementById("poster");
const posterMissing  = document.getElementById("poster-missing");
const movieTitle     = document.getElementById("movie-title");
const movieYear      = document.getElementById("movie-year");
const rtBadge        = document.getElementById("rt-badge");
const movieMeta      = document.getElementById("movie-meta");
const moviePlot      = document.getElementById("movie-plot");
const movieCredits   = document.getElementById("movie-credits");

const retailersFrame = document.getElementById("retailers");
const retailersQuery = document.getElementById("retailers-query");
const retailerGroups = document.getElementById("retailer-groups");
const formatButtons  = document.querySelectorAll(".format-button");


/* ---------- State ---------- */

// The movie currently on screen, or null before the first search.
// Retailer links are rebuilt from this whenever the format changes.
let currentMovie = null;

// The picked disc format. Matches the data-format values in index.html.
let currentFormat = "DVD";


/* ---------- Curtains ---------- */

/*
 * On a first visit the theatre curtains start closed, then slide
 * open to reveal the search bar. localStorage remembers the visit
 * so returning visitors skip straight to the search bar. The
 * class is added before first paint matters here because this
 * script is deferred — it runs after the HTML is parsed but the
 * curtains have a CSS transition, so we add the closed class,
 * force a reflow so the browser registers the closed position,
 * then remove it to trigger the slide-open animation.
 */
function openCurtains() {
  const VISITED_KEY = "the-video-store-visited";

  if (localStorage.getItem(VISITED_KEY)) {
    return; // Returning visitor: curtains stay open.
  }
  localStorage.setItem(VISITED_KEY, "yes");

  searchFrame.classList.add("curtains-closed");
  void searchFrame.offsetWidth; // Force reflow (see comment above).
  requestAnimationFrame(() => {
    searchFrame.classList.remove("curtains-closed");
  });
}


/* ---------- OMDb lookup ---------- */

/**
 * Ask OMDb for one movie by title, with an optional year to tell
 * remakes apart (Ben-Hur 1959 vs Ben-Hur 2016).
 *
 * Returns the movie object on success. Throws an Error with a
 * plain-language message on failure, which the caller shows in
 * the status line.
 */
async function fetchMovie(title, year) {
  const params = new URLSearchParams({
    apikey: OMDB_API_KEY,
    t: title,
    type: "movie",
    plot: "short",
  });
  if (year) {
    params.set("y", year);
  }

  let response;
  try {
    response = await fetch(OMDB_URL + "?" + params.toString());
  } catch (networkError) {
    throw new Error("Couldn't reach the movie database. Check your connection and try again.");
  }

  const data = await response.json();

  // OMDb answers HTTP 200 even for "not found"; the real verdict
  // is in the Response field.
  if (data.Response !== "True") {
    if (data.Error === "Movie not found!") {
      throw new Error("No movie found with that title. Check the spelling, or add the year.");
    }
    if (data.Error === "Invalid API key!") {
      throw new Error("The site's OMDb key isn't working right now.");
    }
    if (data.Error === "Request limit reached!") {
      throw new Error("The daily lookup limit is used up. Try again tomorrow.");
    }
    throw new Error(data.Error || "Something went wrong with the lookup.");
  }

  return data;
}

/**
 * Pull the Rotten Tomatoes score out of OMDb's Ratings list.
 * The list can hold IMDb, Rotten Tomatoes, and Metacritic
 * entries, and Rotten Tomatoes is sometimes missing entirely —
 * then this returns null and the badge says so.
 */
function rottenTomatoesScore(movie) {
  if (!Array.isArray(movie.Ratings)) {
    return null;
  }
  const entry = movie.Ratings.find((rating) => rating.Source === "Rotten Tomatoes");
  return entry ? entry.Value : null;
}


/* ---------- Showing the movie ---------- */

/*
 * Fill the "Now Showing" frame. Everything from the API goes in
 * through textContent, never innerHTML, so movie data can never
 * inject markup into the page.
 */
function showMovie(movie) {
  movieTitle.textContent = movie.Title;
  movieYear.textContent = "(" + movie.Year + ")";

  const score = rottenTomatoesScore(movie);
  if (score) {
    rtBadge.textContent = "Rotten Tomatoes: " + score;
    rtBadge.classList.remove("rt-missing");
  } else {
    rtBadge.textContent = "No Rotten Tomatoes score";
    rtBadge.classList.add("rt-missing");
  }

  // "PG-13 · 212 min · Adventure, Drama" — skipping any part
  // OMDb reports as "N/A".
  const metaParts = [movie.Rated, movie.Runtime, movie.Genre]
    .filter((part) => part && part !== "N/A");
  movieMeta.textContent = metaParts.join(" · ");

  moviePlot.textContent = movie.Plot && movie.Plot !== "N/A"
    ? movie.Plot
    : "No description available.";

  const creditParts = [];
  if (movie.Director && movie.Director !== "N/A") {
    creditParts.push("Directed by " + movie.Director);
  }
  if (movie.Actors && movie.Actors !== "N/A") {
    creditParts.push("Starring " + movie.Actors);
  }
  movieCredits.textContent = creditParts.join(" · ");

  if (movie.Poster && movie.Poster !== "N/A") {
    posterImg.src = movie.Poster;
    posterImg.alt = "Poster for " + movie.Title + " (" + movie.Year + ")";
    posterImg.hidden = false;
    posterMissing.hidden = true;
  } else {
    posterImg.hidden = true;
    posterMissing.hidden = false;
  }

  resultFrame.hidden = false;
}


/* ---------- Retailer buttons ---------- */

/*
 * The search text sent to every store, e.g. "Ben-Hur 1959 DVD".
 * Built from the title and year OMDb returned (not what the
 * visitor typed), so the store search uses the canonical title.
 */
function retailerSearchText() {
  const term = FORMAT_SEARCH_TERMS[currentFormat];
  return currentMovie.Title + " " + currentMovie.Year + " " + term;
}

/*
 * Rebuild every retailer button for the current movie and format.
 * Called after a successful search and whenever the format
 * picker changes.
 */
function buildRetailerButtons() {
  const searchText = retailerSearchText();
  retailersQuery.textContent = "“" + searchText + "”";

  // Clear the previous movie's buttons.
  retailerGroups.textContent = "";

  for (const { group, stores } of RETAILERS) {
    const groupDiv = document.createElement("div");
    groupDiv.className = "retailer-group";

    const heading = document.createElement("h3");
    heading.textContent = group;
    groupDiv.appendChild(heading);

    const buttonsDiv = document.createElement("div");
    buttonsDiv.className = "retailer-buttons";

    for (const store of stores) {
      const link = document.createElement("a");
      link.className = "retailer-button";
      link.textContent = store.name;
      link.href = store.url.replace("{q}", encodeURIComponent(searchText));
      link.target = "_blank";
      link.rel = "noopener";
      buttonsDiv.appendChild(link);
    }

    groupDiv.appendChild(buttonsDiv);
    retailerGroups.appendChild(groupDiv);
  }

  retailersFrame.hidden = false;
}

/*
 * Mark the picked format button and rebuild the retailer links
 * with the new format word.
 */
function pickFormat(format) {
  currentFormat = format;
  for (const button of formatButtons) {
    button.classList.toggle("picked", button.dataset.format === format);
  }
  if (currentMovie) {
    buildRetailerButtons();
  }
}


/* ---------- Wiring ---------- */

searchForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const title = titleInput.value.trim();
  const year = yearInput.value.trim();
  if (!title) {
    return;
  }

  searchButton.disabled = true;
  searchStatus.textContent = "Searching…";

  try {
    const movie = await fetchMovie(title, year);
    currentMovie = movie;
    showMovie(movie);
    buildRetailerButtons();
    searchStatus.textContent = "";
    resultFrame.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    searchStatus.textContent = error.message;
  } finally {
    searchButton.disabled = false;
  }
});

// One delegated listener for the three format buttons.
document.querySelector(".format-picker").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button) {
    pickFormat(button.dataset.format);
  }
});

// Start: curtains for first-time visitors, DVD picked by default.
openCurtains();
pickFormat("DVD");
