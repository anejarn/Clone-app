import type { GuestLocale } from "@/lib/i18n/locales";
import type { NeighbourhoodText } from "./neighbourhood";

/**
 * Sigma's own editorial text for each neighbourhood it knows (lib/neighbourhoods.ts), in the seven guest languages:
 * what the public neighbourhood page shows until the team writes its own text for that language in the back-office
 * (neighbourhood_pages.texts, which always wins). Facts to be re-read by the team before release; distances are
 * indicative, by car, outside rush hours. Pure.
 */

type Texts = Record<GuestLocale, Record<string, [intro: string, ...body: string[]]>>;

const T: Texts = {
  fr: {
    hivernage: [
      "L'Hivernage est le quartier des grands hôtels et des jardins, à dix minutes à pied de la Koutoubia : le calme d'une avenue bordée d'orangers, et la médina juste à côté.",
      "Dessiné dans les années 1930 pour les hivernants, le quartier garde ses villas basses, ses palmiers et ses allées ombragées. On y trouve le Théâtre royal, le Palais des congrès, l'avenue Mohammed VI et quelques-uns des restaurants et clubs les plus courus de la ville, à distance de marche de nos logements.",
      "C'est le bon choix pour un premier séjour : la place Jemaa el-Fna se rejoint à pied par l'avenue Mohammed V, les jardins de la Ménara sont à cinq minutes en taxi, et l'aéroport à un quart d'heure. Notre conciergerie y organise volontiers un transfert ou une voiture avec chauffeur.",
    ],
    gueliz: [
      "Guéliz est la ville nouvelle de Marrakech : cafés en terrasse, galeries d'art, boutiques de créateurs et une vraie vie de quartier, de jour comme de soir.",
      "Tracé au début du XXe siècle autour de l'avenue Mohammed V, Guéliz mêle immeubles Art déco, concept stores et adresses de chefs. Le marché central, le Carré Eden et la gare sont à quelques pas ; le Jardin Majorelle et le musée Yves Saint Laurent bordent le quartier au nord.",
      "Nos appartements y sont pensés pour des séjours confortables et connectés : on y vit comme un Marrakchi, avec la médina à cinq minutes en taxi ou vingt minutes à pied par l'avenue. Idéal pour un long week-end, un séjour de travail ou un voyage à deux.",
    ],
    medina: [
      "La médina est le cœur millénaire de Marrakech : remparts ocre, souks, riads à patio et la place Jemaa el-Fna, inscrite au patrimoine de l'humanité.",
      "Fondée au XIe siècle, la ville ancienne se parcourt à pied : la Koutoubia, le palais de la Bahia, les tombeaux saadiens, le musée Dar Si Said et les souks s'enchaînent dans un rayon d'un kilomètre. Derrière les portes closes, nos riads ouvrent sur un patio, une fontaine et une terrasse au soleil.",
      "Les voitures s'arrêtent aux portes de la médina : un membre de l'équipe vous attend au point convenu et vous accompagne jusqu'au riad avec vos bagages. Le soir, le quartier reste animé autour de la place, puis retrouve un calme profond dans les derbs.",
    ],
    palmeraie: [
      "La Palmeraie, c'est l'espace : des villas avec piscine au milieu des palmiers, le silence la nuit et l'Atlas au loin, à vingt minutes du centre.",
      "Cette oasis de plusieurs milliers d'hectares, plantée dès l'époque almoravide, est devenue le quartier des grandes propriétés, des golfs et des balades à dromadaire au coucher du soleil. Nos villas y disposent de jardins clos, d'une piscine et souvent d'une équipe de maison.",
      "Une voiture ou un chauffeur est conseillé : la médina et Guéliz sont à vingt minutes, l'aéroport à trente. Notre conciergerie organise les trajets, un chef à domicile pour les dîners et les activités autour de la villa, pour un séjour en famille ou entre amis.",
    ],
    agdal: [
      "L'Agdal est le quartier résidentiel moderne du sud de la ville, entre les jardins royaux de l'Agdal et l'avenue Mohammed VI, à dix minutes de l'aéroport.",
      "Les jardins de l'Agdal, vergers et bassins plantés au XIIe siècle, donnent son nom à ce quartier de résidences récentes, de centres commerciaux et de restaurants. Les familles y apprécient les larges avenues, les parcs et la proximité des écoles.",
      "Nos appartements y offrent du confort et des résidences sécurisées avec piscine, à quinze minutes en taxi de la médina et de l'Hivernage. Pratique pour un séjour long, une arrivée tardive ou un départ matinal.",
    ],
    targa: [
      "Targa est le quartier des villas et des jardins, à l'ouest de la ville : résidentiel, verdoyant et paisible, à un quart d'heure de Guéliz.",
      "Prisé des familles marrakchies et des résidents étrangers, Targa aligne villas basses, résidences avec jardins, écoles internationales et commerces de proximité, loin de l'agitation du centre. Les soirées y sont calmes, les matins baignés de lumière sur l'Atlas.",
      "C'est l'adresse d'un séjour au vert avec une voiture : la Palmeraie, Guéliz et la médina se rejoignent en quinze à vingt minutes. Notre équipe peut livrer vos courses, organiser une voiture de location ou un chef à domicile.",
    ],
    ourika: [
      "La route de l'Ourika mène vers l'Atlas : des maisons et villas avec vue sur les montagnes, à vingt-cinq minutes du centre, au départ des plus belles excursions.",
      "Entre la ville et la vallée de l'Ourika, la route traverse jardins et oliveraies : le jardin Anima, le jardin bio-aromatique, puis le marché berbère du lundi à Tnine Ourika et les cascades de Setti Fatma, à une heure de route. Nos logements y offrent des terrasses face à l'Atlas, souvent enneigé l'hiver.",
      "Une voiture est indispensable ; notre conciergerie organise une location, un chauffeur ou une journée guidée dans la vallée. Le soir, on retrouve le silence, les étoiles et un dîner préparé sur place.",
    ],
    agafay: [
      "Agafay est le désert de pierres aux portes de Marrakech : dunes de roche, camps sous tente, dîners sous les étoiles et l'Atlas en toile de fond, à quarante-cinq minutes de la ville.",
      "À une quarantaine de kilomètres au sud-ouest, le plateau d'Agafay offre des horizons de désert sans quitter les environs de la ville. On y vient pour une nuit en camp, une balade à dromadaire ou en quad, un coucher de soleil et, à proximité, le lac de Lalla Takerkoust.",
      "Nos logements et nos partenaires d'Agafay se réservent avec transfert depuis la ville ou l'aéroport. L'équipe organise le dîner, les activités et, pour les séjours combinés, le retour vers un riad de la médina ou une villa de la Palmeraie.",
    ],
    semlalia: [
      "Semlalia est un quartier résidentiel calme au nord-ouest, près de l'université et à dix minutes de Guéliz : des appartements confortables, à prix doux, dans un Marrakech du quotidien.",
      "Bordé par la route de Casablanca, Semlalia vit au rythme de ses cafés de quartier, de ses commerces et de ses jardins. Le Jardin Majorelle et le musée Yves Saint Laurent sont à dix minutes, la gare et l'avenue Mohammed V à peine plus loin.",
      "Nos appartements y conviennent aux séjours de plusieurs semaines, aux voyageurs en déplacement professionnel et aux familles : résidences sécurisées, parking, Wi-Fi fiable. La médina se rejoint en quinze minutes en taxi.",
    ],
    menara: [
      "Le quartier de la Ménara entoure les célèbres jardins et leur bassin du XIIe siècle, face à l'Atlas : résidentiel et calme, à cinq minutes de l'aéroport et dix de l'Hivernage.",
      "Les jardins de la Ménara, leur oliveraie et leur pavillon reflété dans l'eau sont l'une des images les plus connues de Marrakech. Autour, le quartier aligne résidences récentes, avenues larges et commerces, avec l'avenue de la Ménara qui file vers l'Hivernage et la Koutoubia.",
      "Nos logements y sont pratiques pour une arrivée tardive, un départ matinal ou une étape avant l'Atlas : l'aéroport Marrakech-Ménara est tout proche, la médina à quinze minutes en taxi. Un transfert ou une voiture se réserve depuis votre guide d'accueil.",
    ],
  },
  en: {
    hivernage: [
      "Hivernage is the district of grand hotels and gardens, a ten-minute walk from the Koutoubia: the calm of an avenue lined with orange trees, with the medina right next door.",
      "Laid out in the 1930s for winter visitors, the district keeps its low villas, palm trees and shaded walks. The Royal Theatre, the Palais des Congrès, Avenue Mohammed VI and some of the city's most sought-after restaurants and clubs are within walking distance of our homes.",
      "It is the right choice for a first stay: Jemaa el-Fna square is reached on foot along Avenue Mohammed V, the Menara gardens are five minutes away by taxi and the airport a quarter of an hour. Our concierge is happy to arrange a transfer or a car with driver.",
    ],
    gueliz: [
      "Guéliz is Marrakech's new town: pavement cafés, art galleries, designer boutiques and real neighbourhood life, by day and in the evening.",
      "Laid out in the early 20th century around Avenue Mohammed V, Guéliz mixes Art Deco buildings, concept stores and chefs' restaurants. The central market, Carré Eden and the railway station are a few steps away; the Majorelle Garden and the Yves Saint Laurent museum border the district to the north.",
      "Our apartments here are made for comfortable, well-connected stays: you live like a local, with the medina five minutes away by taxi or twenty on foot along the avenue. Ideal for a long weekend, a working stay or a trip for two.",
    ],
    medina: [
      "The medina is the thousand-year-old heart of Marrakech: ochre ramparts, souks, courtyard riads and Jemaa el-Fna square, a World Heritage site.",
      "Founded in the 11th century, the old town is explored on foot: the Koutoubia, the Bahia Palace, the Saadian Tombs, the Dar Si Said museum and the souks follow one another within a kilometre. Behind closed doors, our riads open onto a courtyard, a fountain and a sunny roof terrace.",
      "Cars stop at the gates of the medina: a member of the team waits for you at the agreed point and walks you to the riad with your luggage. In the evening the district stays lively around the square, then falls deeply quiet in the derbs.",
    ],
    palmeraie: [
      "The Palmeraie means space: villas with pools among the palm trees, silence at night and the Atlas in the distance, twenty minutes from the centre.",
      "This oasis of several thousand hectares, planted in Almoravid times, has become the district of large estates, golf courses and camel rides at sunset. Our villas here have walled gardens, a pool and often house staff.",
      "A car or a driver is recommended: the medina and Guéliz are twenty minutes away, the airport thirty. Our concierge arranges journeys, a private chef for dinners and activities around the villa, for a stay with family or friends.",
    ],
    agdal: [
      "Agdal is the modern residential district in the south of the city, between the royal Agdal gardens and Avenue Mohammed VI, ten minutes from the airport.",
      "The Agdal gardens, orchards and pools planted in the 12th century, give their name to this district of recent residences, shopping centres and restaurants. Families appreciate the wide avenues, the parks and the schools nearby.",
      "Our apartments here offer comfort and secure residences with pools, fifteen minutes by taxi from the medina and Hivernage. Practical for a long stay, a late arrival or an early departure.",
    ],
    targa: [
      "Targa is the district of villas and gardens to the west of the city: residential, green and peaceful, a quarter of an hour from Guéliz.",
      "Popular with Marrakchi families and foreign residents, Targa lines up low villas, residences with gardens, international schools and local shops, away from the bustle of the centre. Evenings are quiet, mornings bathed in light on the Atlas.",
      "It is the address for a stay in the green with a car: the Palmeraie, Guéliz and the medina are fifteen to twenty minutes away. Our team can deliver your groceries, arrange a rental car or a private chef.",
    ],
    ourika: [
      "The Ourika road leads towards the Atlas: houses and villas with mountain views, twenty-five minutes from the centre, at the start of the finest excursions.",
      "Between the city and the Ourika valley, the road crosses gardens and olive groves: the Anima garden, the organic aromatic garden, then the Monday Berber market at Tnine Ourika and the Setti Fatma waterfalls, an hour's drive away. Our homes here have terraces facing the Atlas, often snow-capped in winter.",
      "A car is essential; our concierge arranges a rental, a driver or a guided day in the valley. In the evening, silence, stars and a dinner cooked on site.",
    ],
    agafay: [
      "Agafay is the stone desert at the gates of Marrakech: rocky dunes, tented camps, dinners under the stars and the Atlas as a backdrop, forty-five minutes from the city.",
      "Some forty kilometres to the south-west, the Agafay plateau offers desert horizons without leaving the surroundings of the city. People come for a night in a camp, a camel or quad ride, a sunset and, nearby, Lalla Takerkoust lake.",
      "Our homes and partners in Agafay are booked with a transfer from the city or the airport. The team arranges dinner, activities and, for combined stays, the return to a riad in the medina or a villa in the Palmeraie.",
    ],
    semlalia: [
      "Semlalia is a quiet residential district to the north-west, near the university and ten minutes from Guéliz: comfortable apartments at gentle prices, in everyday Marrakech.",
      "Bordered by the Casablanca road, Semlalia lives to the rhythm of its neighbourhood cafés, shops and gardens. The Majorelle Garden and the Yves Saint Laurent museum are ten minutes away, the station and Avenue Mohammed V barely further.",
      "Our apartments here suit stays of several weeks, business travellers and families: secure residences, parking, reliable Wi-Fi. The medina is fifteen minutes away by taxi.",
    ],
    menara: [
      "The Menara district surrounds the famous gardens and their 12th-century pool facing the Atlas: residential and calm, five minutes from the airport and ten from Hivernage.",
      "The Menara gardens, their olive grove and their pavilion reflected in the water are one of the best-known images of Marrakech. Around them, the district lines up recent residences, wide avenues and shops, with Avenue de la Menara running towards Hivernage and the Koutoubia.",
      "Our homes here are practical for a late arrival, an early departure or a stopover before the Atlas: Marrakech-Menara airport is very close, the medina fifteen minutes away by taxi. A transfer or a car is booked from your welcome guide.",
    ],
  },
  es: {
    hivernage: [
      "Hivernage es el barrio de los grandes hoteles y los jardines, a diez minutos a pie de la Kutubía: la calma de una avenida bordeada de naranjos, con la medina al lado.",
      "Trazado en los años treinta para los visitantes de invierno, el barrio conserva sus villas bajas, sus palmeras y sus paseos a la sombra. El Teatro Real, el Palacio de Congresos, la avenida Mohammed VI y algunos de los restaurantes y clubes más solicitados de la ciudad están a un paso de nuestros alojamientos.",
      "Es la buena elección para una primera estancia: la plaza Jemaa el-Fna se alcanza a pie por la avenida Mohammed V, los jardines de la Menara están a cinco minutos en taxi y el aeropuerto a un cuarto de hora. Nuestra conserjería organiza con gusto un traslado o un coche con chófer.",
    ],
    gueliz: [
      "Guéliz es la ciudad nueva de Marrakech: cafés con terraza, galerías de arte, tiendas de diseñadores y una auténtica vida de barrio, de día y de noche.",
      "Trazado a principios del siglo XX en torno a la avenida Mohammed V, Guéliz mezcla edificios art déco, concept stores y restaurantes de chef. El mercado central, el Carré Eden y la estación están a pocos pasos; el Jardín Majorelle y el museo Yves Saint Laurent bordean el barrio por el norte.",
      "Nuestros apartamentos están pensados para estancias cómodas y bien conectadas: se vive como un marrakchi, con la medina a cinco minutos en taxi o veinte a pie por la avenida. Ideal para un fin de semana largo, una estancia de trabajo o un viaje en pareja.",
    ],
    medina: [
      "La medina es el corazón milenario de Marrakech: murallas ocres, zocos, riads con patio y la plaza Jemaa el-Fna, Patrimonio de la Humanidad.",
      "Fundada en el siglo XI, la ciudad antigua se recorre a pie: la Kutubía, el palacio de la Bahía, las tumbas saadíes, el museo Dar Si Said y los zocos se suceden en un radio de un kilómetro. Tras las puertas cerradas, nuestros riads se abren a un patio, una fuente y una azotea al sol.",
      "Los coches se detienen en las puertas de la medina: un miembro del equipo le espera en el punto acordado y le acompaña hasta el riad con su equipaje. Por la noche el barrio sigue animado en torno a la plaza y luego recupera una calma profunda en los derbs.",
    ],
    palmeraie: [
      "La Palmeraie es espacio: villas con piscina entre las palmeras, silencio por la noche y el Atlas a lo lejos, a veinte minutos del centro.",
      "Este oasis de varios miles de hectáreas, plantado desde la época almorávide, se ha convertido en el barrio de las grandes propiedades, los campos de golf y los paseos en dromedario al atardecer. Nuestras villas disponen de jardines cerrados, piscina y a menudo personal de casa.",
      "Se recomienda coche o chófer: la medina y Guéliz están a veinte minutos, el aeropuerto a treinta. Nuestra conserjería organiza los trayectos, un chef a domicilio para las cenas y las actividades en torno a la villa, para una estancia en familia o entre amigos.",
    ],
    agdal: [
      "Agdal es el barrio residencial moderno del sur de la ciudad, entre los jardines reales del Agdal y la avenida Mohammed VI, a diez minutos del aeropuerto.",
      "Los jardines del Agdal, huertos y estanques plantados en el siglo XII, dan nombre a este barrio de residencias recientes, centros comerciales y restaurantes. Las familias aprecian las amplias avenidas, los parques y la cercanía de los colegios.",
      "Nuestros apartamentos ofrecen confort y residencias seguras con piscina, a quince minutos en taxi de la medina y de Hivernage. Práctico para una estancia larga, una llegada tardía o una salida temprana.",
    ],
    targa: [
      "Targa es el barrio de las villas y los jardines, al oeste de la ciudad: residencial, verde y tranquilo, a un cuarto de hora de Guéliz.",
      "Apreciado por las familias marrakchíes y los residentes extranjeros, Targa alinea villas bajas, residencias con jardín, colegios internacionales y comercios de proximidad, lejos del bullicio del centro. Las noches son tranquilas y las mañanas, bañadas de luz sobre el Atlas.",
      "Es la dirección para una estancia en verde con coche: la Palmeraie, Guéliz y la medina están a quince o veinte minutos. Nuestro equipo puede entregar la compra, organizar un coche de alquiler o un chef a domicilio.",
    ],
    ourika: [
      "La carretera del Ourika lleva hacia el Atlas: casas y villas con vistas a las montañas, a veinticinco minutos del centro, en el punto de partida de las mejores excursiones.",
      "Entre la ciudad y el valle del Ourika, la carretera atraviesa jardines y olivares: el jardín Anima, el jardín bioaromático, luego el mercado bereber de los lunes en Tnine Ourika y las cascadas de Setti Fatma, a una hora en coche. Nuestros alojamientos tienen terrazas frente al Atlas, a menudo nevado en invierno.",
      "El coche es indispensable; nuestra conserjería organiza un alquiler, un chófer o una jornada guiada por el valle. Por la noche, silencio, estrellas y una cena preparada en casa.",
    ],
    agafay: [
      "Agafay es el desierto de piedra a las puertas de Marrakech: dunas rocosas, campamentos de tiendas, cenas bajo las estrellas y el Atlas de fondo, a cuarenta y cinco minutos de la ciudad.",
      "A unos cuarenta kilómetros al suroeste, la meseta de Agafay ofrece horizontes de desierto sin salir de los alrededores de la ciudad. Se viene por una noche en campamento, un paseo en dromedario o en quad, una puesta de sol y, cerca, el lago de Lalla Takerkoust.",
      "Nuestros alojamientos y socios de Agafay se reservan con traslado desde la ciudad o el aeropuerto. El equipo organiza la cena, las actividades y, en las estancias combinadas, el regreso a un riad de la medina o a una villa de la Palmeraie.",
    ],
    semlalia: [
      "Semlalia es un barrio residencial tranquilo al noroeste, cerca de la universidad y a diez minutos de Guéliz: apartamentos cómodos, a precios suaves, en el Marrakech de cada día.",
      "Bordeado por la carretera de Casablanca, Semlalia vive al ritmo de sus cafés de barrio, sus comercios y sus jardines. El Jardín Majorelle y el museo Yves Saint Laurent están a diez minutos; la estación y la avenida Mohammed V, apenas más lejos.",
      "Nuestros apartamentos convienen a estancias de varias semanas, viajeros de negocios y familias: residencias seguras, aparcamiento, wifi fiable. La medina se alcanza en quince minutos en taxi.",
    ],
    menara: [
      "El barrio de la Menara rodea los célebres jardines y su estanque del siglo XII frente al Atlas: residencial y tranquilo, a cinco minutos del aeropuerto y diez de Hivernage.",
      "Los jardines de la Menara, su olivar y su pabellón reflejado en el agua son una de las imágenes más conocidas de Marrakech. Alrededor, el barrio alinea residencias recientes, amplias avenidas y comercios, con la avenida de la Menara que lleva hacia Hivernage y la Kutubía.",
      "Nuestros alojamientos son prácticos para una llegada tardía, una salida temprana o una etapa antes del Atlas: el aeropuerto Marrakech-Menara está muy cerca y la medina a quince minutos en taxi. Un traslado o un coche se reservan desde su guía de bienvenida.",
    ],
  },
  it: {
    hivernage: [
      "L'Hivernage è il quartiere dei grandi alberghi e dei giardini, a dieci minuti a piedi dalla Koutoubia: la quiete di un viale di aranci, con la medina accanto.",
      "Disegnato negli anni Trenta per i villeggianti invernali, il quartiere conserva ville basse, palme e viali ombreggiati. Il Teatro Reale, il Palazzo dei Congressi, l'avenue Mohammed VI e alcuni dei ristoranti e club più ambiti della città sono a pochi passi dai nostri alloggi.",
      "È la scelta giusta per un primo soggiorno: piazza Jemaa el-Fna si raggiunge a piedi lungo l'avenue Mohammed V, i giardini della Menara sono a cinque minuti di taxi e l'aeroporto a un quarto d'ora. Il nostro concierge organizza volentieri un transfer o un'auto con autista.",
    ],
    gueliz: [
      "Guéliz è la città nuova di Marrakech: caffè all'aperto, gallerie d'arte, boutique di designer e una vera vita di quartiere, di giorno e di sera.",
      "Tracciato all'inizio del Novecento intorno all'avenue Mohammed V, Guéliz unisce palazzi art déco, concept store e indirizzi di chef. Il mercato centrale, il Carré Eden e la stazione sono a pochi passi; il Giardino Majorelle e il museo Yves Saint Laurent delimitano il quartiere a nord.",
      "I nostri appartamenti sono pensati per soggiorni comodi e ben collegati: si vive come un marrakchino, con la medina a cinque minuti di taxi o venti a piedi lungo il viale. Ideale per un weekend lungo, un soggiorno di lavoro o un viaggio in due.",
    ],
    medina: [
      "La medina è il cuore millenario di Marrakech: mura ocra, souk, riad con patio e piazza Jemaa el-Fna, patrimonio dell'umanità.",
      "Fondata nell'XI secolo, la città vecchia si percorre a piedi: la Koutoubia, il palazzo Bahia, le tombe saadiane, il museo Dar Si Said e i souk si susseguono nel raggio di un chilometro. Dietro le porte chiuse, i nostri riad si aprono su un patio, una fontana e una terrazza al sole.",
      "Le auto si fermano alle porte della medina: un membro del team vi aspetta nel punto concordato e vi accompagna al riad con i bagagli. La sera il quartiere resta animato intorno alla piazza, poi ritrova una quiete profonda nei derb.",
    ],
    palmeraie: [
      "La Palmeraie è spazio: ville con piscina tra le palme, silenzio di notte e l'Atlante in lontananza, a venti minuti dal centro.",
      "Quest'oasi di diverse migliaia di ettari, piantata fin dall'epoca almoravide, è diventata il quartiere delle grandi proprietà, dei campi da golf e delle passeggiate a dorso di dromedario al tramonto. Le nostre ville hanno giardini recintati, piscina e spesso personale di casa.",
      "Si consiglia un'auto o un autista: la medina e Guéliz sono a venti minuti, l'aeroporto a trenta. Il nostro concierge organizza gli spostamenti, uno chef a domicilio per le cene e le attività intorno alla villa, per un soggiorno in famiglia o tra amici.",
    ],
    agdal: [
      "L'Agdal è il quartiere residenziale moderno a sud della città, tra i giardini reali dell'Agdal e l'avenue Mohammed VI, a dieci minuti dall'aeroporto.",
      "I giardini dell'Agdal, frutteti e vasche piantati nel XII secolo, danno il nome a questo quartiere di residenze recenti, centri commerciali e ristoranti. Le famiglie ne apprezzano i viali ampi, i parchi e la vicinanza delle scuole.",
      "I nostri appartamenti offrono comfort e residenze sicure con piscina, a quindici minuti di taxi dalla medina e dall'Hivernage. Pratico per un soggiorno lungo, un arrivo tardivo o una partenza mattutina.",
    ],
    targa: [
      "Targa è il quartiere delle ville e dei giardini, a ovest della città: residenziale, verde e tranquillo, a un quarto d'ora da Guéliz.",
      "Amato dalle famiglie marrakchine e dai residenti stranieri, Targa allinea ville basse, residenze con giardino, scuole internazionali e negozi di vicinato, lontano dal trambusto del centro. Le serate sono tranquille, le mattine inondate di luce sull'Atlante.",
      "È l'indirizzo per un soggiorno nel verde con un'auto: la Palmeraie, Guéliz e la medina si raggiungono in quindici-venti minuti. Il nostro team può consegnare la spesa, organizzare un'auto a noleggio o uno chef a domicilio.",
    ],
    ourika: [
      "La strada dell'Ourika porta verso l'Atlante: case e ville con vista sulle montagne, a venticinque minuti dal centro, alla partenza delle escursioni più belle.",
      "Tra la città e la valle dell'Ourika, la strada attraversa giardini e uliveti: il giardino Anima, il giardino bio-aromatico, poi il mercato berbero del lunedì a Tnine Ourika e le cascate di Setti Fatma, a un'ora di auto. I nostri alloggi hanno terrazze di fronte all'Atlante, spesso innevato d'inverno.",
      "L'auto è indispensabile; il nostro concierge organizza un noleggio, un autista o una giornata guidata nella valle. La sera, silenzio, stelle e una cena preparata sul posto.",
    ],
    agafay: [
      "Agafay è il deserto di pietra alle porte di Marrakech: dune rocciose, campi tendati, cene sotto le stelle e l'Atlante sullo sfondo, a quarantacinque minuti dalla città.",
      "A una quarantina di chilometri a sud-ovest, l'altopiano di Agafay offre orizzonti di deserto senza lasciare i dintorni della città. Ci si viene per una notte in campo, una passeggiata a dorso di dromedario o in quad, un tramonto e, vicino, il lago di Lalla Takerkoust.",
      "I nostri alloggi e partner di Agafay si prenotano con transfer dalla città o dall'aeroporto. Il team organizza la cena, le attività e, per i soggiorni combinati, il ritorno in un riad della medina o in una villa della Palmeraie.",
    ],
    semlalia: [
      "Semlalia è un quartiere residenziale tranquillo a nord-ovest, vicino all'università e a dieci minuti da Guéliz: appartamenti comodi, a prezzi contenuti, nella Marrakech di tutti i giorni.",
      "Costeggiato dalla strada di Casablanca, Semlalia vive al ritmo dei suoi caffè di quartiere, dei negozi e dei giardini. Il Giardino Majorelle e il museo Yves Saint Laurent sono a dieci minuti, la stazione e l'avenue Mohammed V poco più in là.",
      "I nostri appartamenti sono adatti a soggiorni di più settimane, a chi viaggia per lavoro e alle famiglie: residenze sicure, parcheggio, Wi-Fi affidabile. La medina si raggiunge in quindici minuti di taxi.",
    ],
    menara: [
      "Il quartiere della Menara circonda i celebri giardini e la loro vasca del XII secolo di fronte all'Atlante: residenziale e tranquillo, a cinque minuti dall'aeroporto e dieci dall'Hivernage.",
      "I giardini della Menara, il loro uliveto e il padiglione riflesso nell'acqua sono una delle immagini più note di Marrakech. Intorno, il quartiere allinea residenze recenti, viali ampi e negozi, con l'avenue de la Menara che corre verso l'Hivernage e la Koutoubia.",
      "I nostri alloggi sono pratici per un arrivo tardivo, una partenza mattutina o una tappa prima dell'Atlante: l'aeroporto Marrakech-Menara è vicinissimo, la medina a quindici minuti di taxi. Un transfer o un'auto si prenotano dalla guida di benvenuto.",
    ],
  },
  nl: {
    hivernage: [
      "Hivernage is de wijk van de grote hotels en tuinen, op tien minuten lopen van de Koutoubia: de rust van een laan met sinaasappelbomen, met de medina ernaast.",
      "Aangelegd in de jaren dertig voor wintergasten, behoudt de wijk haar lage villa's, palmen en schaduwrijke lanen. Het Koninklijk Theater, het Palais des Congrès, de Avenue Mohammed VI en enkele van de meest gewilde restaurants en clubs van de stad liggen op loopafstand van onze verblijven.",
      "De juiste keuze voor een eerste verblijf: het Jemaa el-Fna-plein bereikt u te voet via de Avenue Mohammed V, de Menara-tuinen liggen op vijf minuten met de taxi en de luchthaven op een kwartier. Onze conciërge regelt graag een transfer of een auto met chauffeur.",
    ],
    gueliz: [
      "Guéliz is de nieuwe stad van Marrakech: terrasjes, kunstgaleries, designerwinkels en echt buurtleven, overdag en 's avonds.",
      "Begin twintigste eeuw aangelegd rond de Avenue Mohammed V, combineert Guéliz art-decogebouwen, conceptstores en restaurants van chefs. De centrale markt, Carré Eden en het station liggen op een paar stappen; de Majorelle-tuin en het Yves Saint Laurent-museum begrenzen de wijk in het noorden.",
      "Onze appartementen zijn gemaakt voor comfortabele, goed verbonden verblijven: u leeft als een Marrakchi, met de medina op vijf minuten met de taxi of twintig te voet langs de avenue. Ideaal voor een lang weekend, een werkverblijf of een reis met z'n tweeën.",
    ],
    medina: [
      "De medina is het duizend jaar oude hart van Marrakech: okerkleurige muren, soeks, riads met patio en het Jemaa el-Fna-plein, werelderfgoed.",
      "De oude stad, gesticht in de elfde eeuw, verkent u te voet: de Koutoubia, het Bahia-paleis, de Saadische graven, het Dar Si Said-museum en de soeks volgen elkaar op binnen een kilometer. Achter gesloten deuren openen onze riads zich op een patio, een fontein en een zonnig dakterras.",
      "Auto's stoppen bij de poorten van de medina: een teamlid wacht u op de afgesproken plek op en begeleidt u met uw bagage naar de riad. 's Avonds blijft de wijk levendig rond het plein en wordt het daarna diep stil in de derbs.",
    ],
    palmeraie: [
      "De Palmeraie betekent ruimte: villa's met zwembad tussen de palmen, stilte 's nachts en de Atlas in de verte, op twintig minuten van het centrum.",
      "Deze oase van enkele duizenden hectaren, aangeplant in de Almoravidische tijd, is de wijk geworden van grote landgoederen, golfbanen en kameeltochten bij zonsondergang. Onze villa's hebben ommuurde tuinen, een zwembad en vaak huispersoneel.",
      "Een auto of chauffeur is aan te raden: de medina en Guéliz liggen op twintig minuten, de luchthaven op dertig. Onze conciërge regelt de ritten, een privékok voor de diners en activiteiten rond de villa, voor een verblijf met familie of vrienden.",
    ],
    agdal: [
      "Agdal is de moderne woonwijk in het zuiden van de stad, tussen de koninklijke Agdal-tuinen en de Avenue Mohammed VI, op tien minuten van de luchthaven.",
      "De Agdal-tuinen, boomgaarden en bassins aangelegd in de twaalfde eeuw, geven hun naam aan deze wijk van recente residenties, winkelcentra en restaurants. Gezinnen waarderen de brede lanen, de parken en de scholen dichtbij.",
      "Onze appartementen bieden comfort en beveiligde residenties met zwembad, op vijftien minuten met de taxi van de medina en Hivernage. Praktisch voor een lang verblijf, een late aankomst of een vroeg vertrek.",
    ],
    targa: [
      "Targa is de wijk van villa's en tuinen in het westen van de stad: residentieel, groen en rustig, op een kwartier van Guéliz.",
      "Geliefd bij Marrakchi-gezinnen en buitenlandse bewoners, telt Targa lage villa's, residenties met tuin, internationale scholen en buurtwinkels, ver van de drukte van het centrum. De avonden zijn rustig, de ochtenden baden in licht op de Atlas.",
      "Het adres voor een verblijf in het groen met een auto: de Palmeraie, Guéliz en de medina liggen op vijftien tot twintig minuten. Ons team kan uw boodschappen bezorgen, een huurauto of een privékok regelen.",
    ],
    ourika: [
      "De weg naar de Ourika leidt naar de Atlas: huizen en villa's met uitzicht op de bergen, op vijfentwintig minuten van het centrum, aan het begin van de mooiste excursies.",
      "Tussen de stad en de Ourika-vallei loopt de weg door tuinen en olijfgaarden: de Anima-tuin, de biologische kruidentuin, dan de Berbermarkt op maandag in Tnine Ourika en de watervallen van Setti Fatma, op een uur rijden. Onze verblijven hebben terrassen met zicht op de Atlas, 's winters vaak besneeuwd.",
      "Een auto is onmisbaar; onze conciërge regelt een huurauto, een chauffeur of een begeleide dag in de vallei. 's Avonds: stilte, sterren en een diner ter plaatse bereid.",
    ],
    agafay: [
      "Agafay is de steenwoestijn aan de poorten van Marrakech: rotsduinen, tentenkampen, diners onder de sterren en de Atlas als decor, op drie kwartier van de stad.",
      "Zo'n veertig kilometer naar het zuidwesten biedt het plateau van Agafay woestijnhorizonten zonder de omgeving van de stad te verlaten. Men komt er voor een nacht in een kamp, een tocht per kameel of quad, een zonsondergang en, vlakbij, het meer van Lalla Takerkoust.",
      "Onze verblijven en partners in Agafay worden geboekt met transfer vanuit de stad of de luchthaven. Het team regelt het diner, de activiteiten en, bij gecombineerde verblijven, de terugkeer naar een riad in de medina of een villa in de Palmeraie.",
    ],
    semlalia: [
      "Semlalia is een rustige woonwijk in het noordwesten, dicht bij de universiteit en op tien minuten van Guéliz: comfortabele appartementen tegen zachte prijzen, in het alledaagse Marrakech.",
      "Begrensd door de weg naar Casablanca leeft Semlalia op het ritme van zijn buurtcafés, winkels en tuinen. De Majorelle-tuin en het Yves Saint Laurent-museum liggen op tien minuten, het station en de Avenue Mohammed V nauwelijks verder.",
      "Onze appartementen passen bij verblijven van meerdere weken, zakenreizigers en gezinnen: beveiligde residenties, parkeerplaats, betrouwbare wifi. De medina bereikt u in vijftien minuten met de taxi.",
    ],
    menara: [
      "De wijk Menara omringt de beroemde tuinen en hun twaalfde-eeuwse bassin tegenover de Atlas: residentieel en rustig, op vijf minuten van de luchthaven en tien van Hivernage.",
      "De Menara-tuinen, hun olijfgaard en het paviljoen dat in het water weerspiegelt, zijn een van de bekendste beelden van Marrakech. Eromheen telt de wijk recente residenties, brede lanen en winkels, met de Avenue de la Menara die naar Hivernage en de Koutoubia loopt.",
      "Onze verblijven zijn praktisch voor een late aankomst, een vroeg vertrek of een tussenstop vóór de Atlas: de luchthaven Marrakech-Menara is vlakbij, de medina op vijftien minuten met de taxi. Een transfer of auto boekt u vanuit uw welkomstgids.",
    ],
  },
  de: {
    hivernage: [
      "Hivernage ist das Viertel der großen Hotels und Gärten, zehn Gehminuten von der Koutoubia: die Ruhe einer von Orangenbäumen gesäumten Allee, die Medina gleich nebenan.",
      "In den 1930er-Jahren für Wintergäste angelegt, bewahrt das Viertel seine niedrigen Villen, Palmen und schattigen Wege. Das Königliche Theater, der Palais des Congrès, die Avenue Mohammed VI und einige der gefragtesten Restaurants und Clubs der Stadt liegen in Gehweite unserer Unterkünfte.",
      "Die richtige Wahl für einen ersten Aufenthalt: Den Platz Jemaa el-Fna erreicht man zu Fuß über die Avenue Mohammed V, die Menara-Gärten in fünf Minuten mit dem Taxi und den Flughafen in einer Viertelstunde. Unser Concierge organisiert gern einen Transfer oder einen Wagen mit Fahrer.",
    ],
    gueliz: [
      "Guéliz ist die Neustadt von Marrakesch: Straßencafés, Kunstgalerien, Designerboutiquen und echtes Viertelleben, tagsüber wie abends.",
      "Anfang des 20. Jahrhunderts um die Avenue Mohammed V angelegt, verbindet Guéliz Art-déco-Gebäude, Concept Stores und Restaurants bekannter Köche. Markthalle, Carré Eden und Bahnhof sind wenige Schritte entfernt; der Jardin Majorelle und das Yves-Saint-Laurent-Museum begrenzen das Viertel im Norden.",
      "Unsere Apartments sind für komfortable, gut angebundene Aufenthalte gemacht: Man lebt wie ein Marrakschi, die Medina fünf Minuten mit dem Taxi oder zwanzig zu Fuß über die Avenue entfernt. Ideal für ein langes Wochenende, einen Arbeitsaufenthalt oder eine Reise zu zweit.",
    ],
    medina: [
      "Die Medina ist das tausendjährige Herz von Marrakesch: ockerfarbene Stadtmauern, Souks, Riads mit Innenhof und der Platz Jemaa el-Fna, Weltkulturerbe.",
      "Die im 11. Jahrhundert gegründete Altstadt erkundet man zu Fuß: Koutoubia, Bahia-Palast, Saadier-Gräber, das Museum Dar Si Said und die Souks folgen im Umkreis eines Kilometers aufeinander. Hinter geschlossenen Türen öffnen sich unsere Riads auf einen Innenhof, einen Brunnen und eine sonnige Dachterrasse.",
      "Autos halten an den Toren der Medina: Ein Teammitglied erwartet Sie am vereinbarten Punkt und begleitet Sie mit Ihrem Gepäck zum Riad. Abends bleibt das Viertel rund um den Platz lebendig, dann kehrt in den Derbs tiefe Ruhe ein.",
    ],
    palmeraie: [
      "Die Palmeraie bedeutet Weite: Villen mit Pool zwischen den Palmen, Stille in der Nacht und der Atlas in der Ferne, zwanzig Minuten vom Zentrum.",
      "Diese mehrere tausend Hektar große Oase, seit der Almoravidenzeit bepflanzt, ist das Viertel der großen Anwesen, Golfplätze und Kamelritte bei Sonnenuntergang geworden. Unsere Villen haben ummauerte Gärten, einen Pool und oft Hauspersonal.",
      "Ein Auto oder ein Fahrer ist empfehlenswert: Medina und Guéliz liegen zwanzig Minuten entfernt, der Flughafen dreißig. Unser Concierge organisiert Fahrten, einen Koch im Haus für die Abendessen und Aktivitäten rund um die Villa, für einen Aufenthalt mit Familie oder Freunden.",
    ],
    agdal: [
      "Agdal ist das moderne Wohnviertel im Süden der Stadt, zwischen den königlichen Agdal-Gärten und der Avenue Mohammed VI, zehn Minuten vom Flughafen.",
      "Die Agdal-Gärten, im 12. Jahrhundert angelegte Obstgärten und Wasserbecken, geben diesem Viertel aus neuen Residenzen, Einkaufszentren und Restaurants seinen Namen. Familien schätzen die breiten Alleen, die Parks und die nahen Schulen.",
      "Unsere Apartments bieten Komfort und bewachte Residenzen mit Pool, fünfzehn Taximinuten von Medina und Hivernage. Praktisch für einen langen Aufenthalt, eine späte Ankunft oder eine frühe Abreise.",
    ],
    targa: [
      "Targa ist das Viertel der Villen und Gärten im Westen der Stadt: wohnlich, grün und ruhig, eine Viertelstunde von Guéliz.",
      "Bei Marrakschi-Familien und ausländischen Residenten beliebt, reiht Targa niedrige Villen, Residenzen mit Gärten, internationale Schulen und Nachbarschaftsläden aneinander, fern vom Trubel des Zentrums. Die Abende sind ruhig, die Morgen in Licht auf dem Atlas getaucht.",
      "Die Adresse für einen Aufenthalt im Grünen mit Auto: Palmeraie, Guéliz und Medina erreicht man in fünfzehn bis zwanzig Minuten. Unser Team liefert Ihre Einkäufe, organisiert einen Mietwagen oder einen Koch im Haus.",
    ],
    ourika: [
      "Die Straße nach Ourika führt in den Atlas: Häuser und Villen mit Bergblick, fünfundzwanzig Minuten vom Zentrum, am Ausgangspunkt der schönsten Ausflüge.",
      "Zwischen Stadt und Ourika-Tal führt die Straße durch Gärten und Olivenhaine: den Garten Anima, den Bio-Kräutergarten, dann den Berbermarkt am Montag in Tnine Ourika und die Wasserfälle von Setti Fatma, eine Fahrstunde entfernt. Unsere Unterkünfte haben Terrassen mit Blick auf den im Winter oft verschneiten Atlas.",
      "Ein Auto ist unverzichtbar; unser Concierge organisiert einen Mietwagen, einen Fahrer oder einen geführten Tag im Tal. Abends: Stille, Sterne und ein vor Ort zubereitetes Abendessen.",
    ],
    agafay: [
      "Agafay ist die Steinwüste vor den Toren von Marrakesch: Felsdünen, Zeltcamps, Abendessen unter Sternen und der Atlas als Kulisse, fünfundvierzig Minuten von der Stadt.",
      "Rund vierzig Kilometer südwestlich bietet das Agafay-Plateau Wüstenhorizonte, ohne die Umgebung der Stadt zu verlassen. Man kommt für eine Nacht im Camp, einen Kamel- oder Quadausflug, einen Sonnenuntergang und, ganz in der Nähe, den See Lalla Takerkoust.",
      "Unsere Unterkünfte und Partner in Agafay werden mit Transfer aus der Stadt oder vom Flughafen gebucht. Das Team organisiert Abendessen, Aktivitäten und bei kombinierten Aufenthalten die Rückkehr in einen Riad der Medina oder eine Villa der Palmeraie.",
    ],
    semlalia: [
      "Semlalia ist ein ruhiges Wohnviertel im Nordwesten, nahe der Universität und zehn Minuten von Guéliz: komfortable Apartments zu sanften Preisen, im alltäglichen Marrakesch.",
      "An der Straße nach Casablanca gelegen, lebt Semlalia im Rhythmus seiner Nachbarschaftscafés, Läden und Gärten. Der Jardin Majorelle und das Yves-Saint-Laurent-Museum liegen zehn Minuten entfernt, Bahnhof und Avenue Mohammed V kaum weiter.",
      "Unsere Apartments eignen sich für mehrwöchige Aufenthalte, Geschäftsreisende und Familien: bewachte Residenzen, Parkplatz, zuverlässiges WLAN. Die Medina erreicht man in fünfzehn Minuten mit dem Taxi.",
    ],
    menara: [
      "Das Viertel Menara umgibt die berühmten Gärten mit ihrem Wasserbecken aus dem 12. Jahrhundert vor dem Atlas: wohnlich und ruhig, fünf Minuten vom Flughafen und zehn von Hivernage.",
      "Die Menara-Gärten, ihr Olivenhain und der sich im Wasser spiegelnde Pavillon gehören zu den bekanntesten Bildern von Marrakesch. Ringsum reiht das Viertel neue Residenzen, breite Alleen und Geschäfte aneinander; die Avenue de la Menara führt nach Hivernage und zur Koutoubia.",
      "Unsere Unterkünfte sind praktisch für eine späte Ankunft, eine frühe Abreise oder eine Etappe vor dem Atlas: Der Flughafen Marrakesch-Menara ist ganz nah, die Medina fünfzehn Taximinuten entfernt. Transfer oder Wagen buchen Sie aus Ihrem Willkommensguide.",
    ],
  },
  ar: {
    hivernage: [
      "حي هيفرناج هو حي الفنادق الكبرى والحدائق، على بعد عشر دقائق سيرًا من الكتبية: هدوء شارع تحفّه أشجار البرتقال، والمدينة القديمة بجواره مباشرة.",
      "صُمّم الحي في ثلاثينيات القرن الماضي لزوّار الشتاء، وما زال يحتفظ بفيلاته المنخفضة ونخيله وممراته الظليلة. المسرح الملكي وقصر المؤتمرات وشارع محمد السادس وبعض أشهر مطاعم المدينة ونواديها كلها على مسافة قريبة سيرًا من إقاماتنا.",
      "إنه الخيار المناسب لإقامة أولى: تصلون إلى ساحة جامع الفنا سيرًا عبر شارع محمد الخامس، وحدائق المنارة على بعد خمس دقائق بسيارة الأجرة، والمطار على بعد ربع ساعة. ويسرّ الكونسيرج لدينا تنظيم نقل أو سيارة مع سائق.",
    ],
    gueliz: [
      "كيليز هو المدينة الجديدة لمراكش: مقاهٍ بشرفات، ومعارض فنية، ومتاجر مصمّمين، وحياة حيّ حقيقية نهارًا ومساءً.",
      "خُطّط الحي مطلع القرن العشرين حول شارع محمد الخامس، ويجمع بين عمارات الآرت ديكو والمتاجر العصرية ومطاعم الطهاة. السوق المركزي وكاري إيدن ومحطة القطار على بعد خطوات؛ وحديقة ماجوريل ومتحف إيف سان لوران يحدّان الحي من الشمال.",
      "شققنا هنا مصمّمة لإقامات مريحة وحسنة الاتصال: تعيشون كأهل مراكش، والمدينة القديمة على بعد خمس دقائق بسيارة الأجرة أو عشرين سيرًا عبر الشارع. مثالية لعطلة نهاية أسبوع طويلة أو إقامة عمل أو رحلة ثنائية.",
    ],
    medina: [
      "المدينة القديمة هي قلب مراكش الذي يعود إلى ألف عام: أسوار مغرة، وأسواق، ورياضات بأفنية، وساحة جامع الفنا المصنّفة تراثًا عالميًا.",
      "تأسست المدينة في القرن الحادي عشر وتُستكشف سيرًا على الأقدام: الكتبية وقصر الباهية وقبور السعديين ومتحف دار السي سعيد والأسواق تتعاقب في دائرة قطرها كيلومتر. وخلف الأبواب المغلقة تنفتح رياضاتنا على فناء ونافورة وشرفة مشمسة.",
      "تتوقف السيارات عند أبواب المدينة: ينتظركم أحد أعضاء الفريق في النقطة المتفق عليها ويرافقكم مع أمتعتكم حتى الرياض. مساءً يبقى الحي حيًّا حول الساحة ثم يعود إلى هدوء عميق في الدروب.",
    ],
    palmeraie: [
      "النخيل تعني الرحابة: فيلات بمسابح بين أشجار النخيل، وصمت الليل، وجبال الأطلس في الأفق، على بعد عشرين دقيقة من الوسط.",
      "هذه الواحة الممتدة على آلاف الهكتارات، المغروسة منذ عهد المرابطين، صارت حيّ الأملاك الكبيرة وملاعب الغولف ونزهات الجِمال عند الغروب. فيلاتنا هنا لها حدائق مسوّرة ومسبح وغالبًا طاقم منزلي.",
      "يُنصح بسيارة أو سائق: المدينة القديمة وكيليز على بعد عشرين دقيقة، والمطار على بعد ثلاثين. ينظّم الكونسيرج لدينا التنقلات، وطاهيًا في المنزل للعشاء، والأنشطة حول الفيلا، لإقامة عائلية أو بين الأصدقاء.",
    ],
    agdal: [
      "أكدال هو الحي السكني الحديث جنوب المدينة، بين حدائق أكدال الملكية وشارع محمد السادس، على بعد عشر دقائق من المطار.",
      "حدائق أكدال، وهي بساتين وأحواض غُرست في القرن الثاني عشر، تمنح اسمها لهذا الحي من الإقامات الحديثة والمراكز التجارية والمطاعم. تقدّر العائلات شوارعه الواسعة وحدائقه وقرب المدارس.",
      "تقدّم شققنا هنا راحة وإقامات محروسة بمسابح، على بعد خمس عشرة دقيقة بسيارة الأجرة من المدينة القديمة وهيفرناج. عملية لإقامة طويلة أو وصول متأخر أو مغادرة مبكرة.",
    ],
    targa: [
      "تاركة هو حي الفيلات والحدائق غرب المدينة: سكني وأخضر وهادئ، على بعد ربع ساعة من كيليز.",
      "يحظى الحي بإقبال العائلات المراكشية والمقيمين الأجانب، وتصطفّ فيه فيلات منخفضة وإقامات بحدائق ومدارس دولية ومتاجر قريبة، بعيدًا عن صخب الوسط. الأمسيات هادئة والصباحات يغمرها الضوء على الأطلس.",
      "إنه عنوان إقامة وسط الخضرة بسيارة: النخيل وكيليز والمدينة القديمة على بعد خمس عشرة إلى عشرين دقيقة. يمكن لفريقنا توصيل مشترياتكم أو تنظيم سيارة مستأجرة أو طاهٍ في المنزل.",
    ],
    ourika: [
      "طريق أوريكا تقود نحو الأطلس: منازل وفيلات بإطلالة على الجبال، على بعد خمس وعشرين دقيقة من الوسط، عند منطلق أجمل الرحلات.",
      "بين المدينة ووادي أوريكا تعبر الطريق حدائق وبساتين زيتون: حديقة أنيما، والحديقة العضوية العطرية، ثم السوق الأمازيغي يوم الاثنين في اثنين أوريكا وشلالات ستي فاطمة على بعد ساعة بالسيارة. إقاماتنا هنا لها شرفات تواجه الأطلس، المكسو بالثلج غالبًا في الشتاء.",
      "السيارة ضرورية؛ ينظّم الكونسيرج لدينا سيارة مستأجرة أو سائقًا أو يومًا مع مرشد في الوادي. ومساءً: الصمت والنجوم وعشاء يُحضَّر في المكان.",
    ],
    agafay: [
      "أكافاي هي الصحراء الحجرية على أبواب مراكش: كثبان صخرية، ومخيمات، وعشاء تحت النجوم، والأطلس في الخلفية، على بعد خمس وأربعين دقيقة من المدينة.",
      "على بعد نحو أربعين كيلومترًا جنوب غرب، تقدّم هضبة أكافاي آفاقًا صحراوية دون مغادرة محيط المدينة. يُقصد المكان لليلة في مخيم، أو نزهة على الجِمال أو بالدراجة الرباعية، أو غروب، وبالقرب منه بحيرة للا تاكركوست.",
      "تُحجز إقاماتنا وشركاؤنا في أكافاي مع نقل من المدينة أو المطار. ينظّم الفريق العشاء والأنشطة، وفي الإقامات المركّبة العودة إلى رياض في المدينة القديمة أو فيلا في النخيل.",
    ],
    semlalia: [
      "السملالية حي سكني هادئ في الشمال الغربي، قرب الجامعة وعلى بعد عشر دقائق من كيليز: شقق مريحة بأسعار معقولة في مراكش اليومية.",
      "يحدّه طريق الدار البيضاء، ويعيش السملالية على إيقاع مقاهي الحي ومتاجره وحدائقه. حديقة ماجوريل ومتحف إيف سان لوران على بعد عشر دقائق، والمحطة وشارع محمد الخامس أبعد بقليل.",
      "تناسب شققنا هنا الإقامات لعدة أسابيع والمسافرين في مهام عمل والعائلات: إقامات محروسة، وموقف سيارات، وواي فاي موثوق. تصلون إلى المدينة القديمة في خمس عشرة دقيقة بسيارة الأجرة.",
    ],
    menara: [
      "حي المنارة يحيط بالحدائق الشهيرة وحوضها الذي يعود إلى القرن الثاني عشر قبالة الأطلس: سكني وهادئ، على بعد خمس دقائق من المطار وعشر من هيفرناج.",
      "حدائق المنارة وبستان زيتونها وجناحها المنعكس في الماء من أشهر صور مراكش. وحولها تصطف إقامات حديثة وشوارع واسعة ومتاجر، مع شارع المنارة الممتد نحو هيفرناج والكتبية.",
      "إقاماتنا هنا عملية لوصول متأخر أو مغادرة مبكرة أو محطة قبل الأطلس: مطار مراكش المنارة قريب جدًا، والمدينة القديمة على بعد خمس عشرة دقيقة بسيارة الأجرة. يُحجز النقل أو السيارة من دليل الاستقبال.",
    ],
  },
};

/** The slugs that have an editorial text (every language has the same ones). */
export const EDITORIAL_SLUGS: readonly string[] = Object.keys(T.fr);

/** Sigma's text for a neighbourhood in `locale`, or undefined for a place the site doesn't know. */
export function editorialText(slug: string, locale: GuestLocale): NeighbourhoodText | undefined {
  const t = T[locale]?.[slug];
  if (!t) return undefined;
  const [intro, ...body] = t;
  return { intro, body: body.join("\n\n") };
}
