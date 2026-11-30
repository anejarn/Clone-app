import type { HelpMessages } from "./index";

/** The help page in English. À FAIRE RELIRE PAR UN TRADUCTEUR HUMAIN avant mise en ligne (docs/I18N_VOYAGEURS.md). */
export const en: HelpMessages = {
  meta: {
    title: "Help",
    description: "Searching for a home on Sigma, what the price includes, your stays and their cancellation, favourites, your account, cookies, and what Sigma offers owners.",
  },
  intro: "How to search for a home in Marrakech, what the price includes, your stays, your favourites, your account, what Sigma stores on your device, and what Sigma offers owners.",
  support: "Our team answers you in French, English, Spanish and Arabic. The site itself can be read in seven languages.",
  toc: "Contents",
  sections: {
    rechercher: "Searching for a home",
    sejours: "Your stays",
    favoris: "Your favourites",
    compte: "Your account",
    cookies: "Cookies and storage on your device",
    proprietaires: "Entrusting your property to Sigma",
  },
  search: {
    intro: "The search bar has three parts: the neighbourhood, the dates and the guests. None of them is required.",
    where:
      "<b>Neighbourhood.</b> Sigma suggests the neighbourhoods of Marrakech, then those matching what you type; pick one with the mouse, or with the arrow keys then Enter. Without a neighbourhood, the search covers every home.",
    dates: "<b>Dates.</b> Choose your arrival date, then your departure date. With dates, only homes free for the whole stay are shown. An arrival date on its own is not taken into account.",
    guests:
      "<b>Guests.</b> Adults (18 and over), children (2 to 17), infants (under 2) and pets, up to {max} adults and children. The homes shown can sleep all the adults and children you entered; with a pet, only those that welcome pets appear.",
    prices:
      "Prices are in Moroccan dirhams (MAD), rounded to the dirham. Without dates, the price shown is the base price of one night, cleaning not included. With dates, it is the total price of the stay: the sum of each night's price, which may vary with the season or an event in Marrakech, plus the home's cleaning fee",
    pricesWithFee: ", plus a service fee of {percent} of these two amounts.",
    pricesNoFee: ". Sigma adds no service fee.",
    minStay: "With dates, only homes whose minimum stay is met are shown: it can be longer over the year-end holidays or during a major event.",
    currencies: "Next to a stay's total, an equivalent in euros, pounds sterling and dollars is given for information only: the price is set and paid in dirhams.",
  },
  stays: {
    list: "Once you are signed in, the <a:trips>My stays</a> page lists your upcoming stays, then your past and cancelled ones, with their dates (DD/MM/YYYY), the number of guests and the total.",
    cancellation:
      "You can cancel an upcoming stay from that page until the day before your arrival. The date that counts is today's date at the destination: on the day of arrival, cancellation is no longer possible. A cancelled stay remains in the list, marked “Cancelled”, and its dates become available to other guests again.",
  },
  wishlists:
    "The heart on a home adds it to your favourites. Without an account, they are kept on this device, in this browser. When you sign in, they are added to your account and removed from the device: you then find them under <a:wishlists>Favourites</a> whenever you are signed in.",
  account: {
    create:
      "To create an account, open the <a:login>Sign in</a> page, choose “Sign up” and enter your first name, your email address and a password of at least 8 characters. You are signed in as soon as the account is created; afterwards you sign in with the same address and password.",
    session: "Your session lasts {days} days on this device and is extended when you come back to the site. To end it earlier, sign out from the menu or the Sign in page.",
  },
  cookies: {
    intro: "Sigma uses no audience-measurement or advertising trackers. Here is everything the site stores in your browser:",
    kindCookie: "Cookie",
    kindLocal: "Local storage",
    kindOffline: "Local database (IndexedDB) and offline cache",
    days: "{n} days",
    minutes: "{n} minutes",
    untilSignIn: "until you sign in",
    untilCleared: "until you clear the site's data",
    untilSignOut: "until sign-out",
    session: "Keeps you signed in. Set when you sign in, deleted when you sign out.",
    sessionCache: "An encrypted copy of your session, so it is not read again on every page. Set while you are signed in, deleted when you sign out.",
    consent: "Remembers that you closed the cookie message.",
    language: "Remembers the language you chose with the language selector. Set only when you choose a language.",
    wishlist: "Your favourites saved without an account, on this device.",
    broadcast: "Tells your other open tabs when you sign out. Contains no personal data: an event, a randomly drawn tab identifier and a date.",
    offline:
      "Sigma team only, on the device of an agent who opens “Ma journée”: their tasks for today and tomorrow, their changes not yet sent (photos included) and a copy of the page so it opens without a network. Everything is erased at sign-out.",
    secure: "On a secure connection (HTTPS), the two sign-in cookies carry the prefix “__Secure-”.",
  },
  owners: {
    intro: "Sigma manages short-term rentals in Marrakech on behalf of owners. It is paid a management commission of <b>{commission} of the rental income</b> of your property, all inclusive.",
    managementTitle: "What management includes",
    services: {
      platforms: "Listing your property on several rental platforms.",
      pricing: "Setting the prices.",
      welcome: "Welcoming guests.",
      cleaning: "Cleaning and linen.",
      maintenance: "Upkeep and maintenance.",
      photos: "Photos of the property.",
      report: "A monthly report.",
    },
    decoration: "Decorating the property before it is put up for rent is possible as an extra, on quotation.",
    licenseTitle: "Law 80-14 licence",
    license: "Sigma prepares for you the licence application required by law 80-14 on tourist accommodation.",
    next: "The owner space and a form to write to us will arrive in a coming version of the site. They are not available yet.",
  },
};
