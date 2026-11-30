import type { HelpMessages } from "./index";

/** The help page in Spanish. À FAIRE RELIRE PAR UN TRADUCTEUR HUMAIN avant mise en ligne (docs/I18N_VOYAGEURS.md). */
export const es: HelpMessages = {
  meta: {
    title: "Ayuda",
    description: "Buscar un alojamiento en Sigma, qué incluye el precio, sus estancias y su cancelación, los favoritos, su cuenta, las cookies y lo que Sigma ofrece a los propietarios.",
  },
  intro: "Cómo buscar un alojamiento en Marrakech, qué incluye el precio, sus estancias, sus favoritos, su cuenta, lo que Sigma guarda en su dispositivo y lo que Sigma ofrece a los propietarios.",
  support: "Nuestro equipo le atiende en francés, inglés, español y árabe. El sitio, por su parte, puede leerse en siete idiomas.",
  toc: "Índice",
  sections: {
    rechercher: "Buscar un alojamiento",
    sejours: "Sus estancias",
    favoris: "Sus favoritos",
    compte: "Su cuenta",
    cookies: "Cookies y almacenamiento en su dispositivo",
    proprietaires: "Confiar su propiedad a Sigma",
  },
  search: {
    intro: "La barra de búsqueda tiene tres partes: el barrio, las fechas y los viajeros. Ninguna es obligatoria.",
    where:
      "<b>Barrio.</b> Sigma propone los barrios de Marrakech y, después, los que coinciden con lo que usted escribe; elija uno con el ratón, o con las flechas y la tecla Intro. Sin barrio, la búsqueda abarca todos los alojamientos.",
    dates: "<b>Fechas.</b> Elija la fecha de llegada y, después, la de salida. Con fechas, solo se muestran los alojamientos libres durante toda la estancia. Una fecha de llegada sola no se tiene en cuenta.",
    guests:
      "<b>Viajeros.</b> Adultos (a partir de 18 años), niños (de 2 a 17 años), bebés (menos de 2 años) y mascotas, hasta {max} adultos y niños. Los alojamientos mostrados pueden acoger a todos los adultos y niños indicados; con una mascota, solo aparecen los que las admiten.",
    prices:
      "Los precios se indican en dírhams marroquíes (MAD), redondeados al dírham. Sin fechas, el precio mostrado es el precio base de una noche, sin limpieza. Con fechas, es el precio total de la estancia: la suma del precio de cada noche, que puede variar según la temporada o un evento en Marrakech, más los gastos de limpieza del alojamiento",
    pricesWithFee: ", más unos gastos de servicio del {percent} de esos dos importes.",
    pricesNoFee: ". Sigma no añade gastos de servicio.",
    minStay: "Con fechas, solo se muestran los alojamientos cuya estancia mínima se cumple: puede ser más larga durante las fiestas de fin de año o un gran evento.",
    currencies: "Junto al total de una estancia se ofrece una equivalencia en euros, libras esterlinas y dólares a título indicativo: el precio se fija y se abona en dírhams.",
  },
  stays: {
    list: "Una vez iniciada la sesión, la página <a:trips>Mis estancias</a> muestra sus próximas estancias y, después, las pasadas y canceladas, con sus fechas (DD/MM/AAAA), el número de viajeros y el total.",
    cancellation:
      "Puede cancelar una estancia futura desde esa página hasta la víspera de su llegada. Cuenta la fecha del día en el destino: el día de la llegada ya no es posible cancelar. Una estancia cancelada permanece en la lista, marcada como «Cancelada», y sus fechas vuelven a estar disponibles para otros viajeros.",
  },
  wishlists:
    "El corazón sobre un alojamiento lo añade a sus favoritos. Sin cuenta, se guardan en este dispositivo, en este navegador. Cuando inicia sesión, se añaden a su cuenta y se retiran del dispositivo: los encontrará después en <a:wishlists>Favoritos</a> siempre que tenga la sesión iniciada.",
  account: {
    create:
      "Para crear una cuenta, abra la página <a:login>Iniciar sesión</a>, elija «Regístrese» e indique su nombre, su correo electrónico y una contraseña de al menos 8 caracteres. La sesión queda iniciada en cuanto se crea la cuenta; después podrá volver a entrar con la misma dirección y la misma contraseña.",
    session: "Su sesión dura {days} días en este dispositivo y se prolonga cuando vuelve al sitio. Para cerrarla antes, cierre sesión desde el menú o desde la página Iniciar sesión.",
  },
  cookies: {
    intro: "Sigma no utiliza ningún rastreador de medición de audiencia ni de publicidad. Esto es todo lo que el sitio guarda en su navegador:",
    kindCookie: "Cookie",
    kindLocal: "Almacenamiento local",
    kindOffline: "Base de datos local (IndexedDB) y caché sin conexión",
    days: "{n} días",
    minutes: "{n} minutos",
    untilSignIn: "hasta que inicie sesión",
    untilCleared: "hasta que borre los datos del sitio",
    untilSignOut: "hasta cerrar la sesión",
    session: "Mantiene su sesión iniciada. Se crea cuando inicia sesión y se elimina al cerrarla.",
    sessionCache: "Copia cifrada de su sesión, para no volver a leerla en cada página. Se crea mientras tiene la sesión iniciada y se elimina al cerrarla.",
    consent: "Recuerda que ha cerrado el mensaje sobre las cookies.",
    language: "Recuerda el idioma que ha elegido con el selector de idioma. Solo se crea cuando elige un idioma.",
    wishlist: "Sus favoritos guardados sin cuenta, en este dispositivo.",
    broadcast: "Avisa a sus otras pestañas abiertas cuando cierra la sesión. No contiene ningún dato personal: un evento, un identificador de pestaña aleatorio y una fecha.",
    offline:
      "Solo para el equipo de Sigma, en el dispositivo de un agente que abre «Ma journée»: sus tareas de hoy y de mañana, sus cambios aún no enviados (fotos incluidas) y una copia de la página para abrirla sin red. Todo se borra al cerrar la sesión.",
    secure: "En una conexión segura (HTTPS), las dos cookies de sesión llevan el prefijo «__Secure-».",
  },
  owners: {
    intro: "Sigma gestiona alquileres de corta duración en Marrakech por cuenta de propietarios. Su remuneración es una comisión de gestión del <b>{commission} de los ingresos por alquiler</b> de su propiedad, todo incluido.",
    managementTitle: "Qué incluye la gestión",
    services: {
      platforms: "La publicación de su propiedad en varias plataformas de alquiler.",
      pricing: "La fijación de los precios.",
      welcome: "La acogida de los viajeros.",
      cleaning: "La limpieza y la ropa de cama.",
      maintenance: "La conservación y el mantenimiento.",
      photos: "Las fotos de la propiedad.",
      report: "Un informe mensual.",
    },
    decoration: "La decoración de la propiedad antes de ponerla en alquiler es posible de forma adicional, con presupuesto previo.",
    licenseTitle: "Autorización 80-14",
    license: "Sigma prepara por usted el expediente de autorización previsto por la ley 80-14 sobre alojamiento turístico.",
    next: "El espacio de propietarios y un formulario para escribirnos llegarán en una próxima versión del sitio. Todavía no están disponibles.",
  },
};
