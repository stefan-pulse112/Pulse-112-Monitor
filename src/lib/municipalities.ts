export interface MunicipalityEntry {
  name: string;
  province: string;
  region: string;
}

/**
 * Uitgebreide Nederlandse gemeenten- en plaatsencatalogus over alle 12 provincies.
 * Inclusief o.a. Hasselt, Genemuiden, Zwartsluis, Zwartewaterland, Staphorst,
 * Dalfsen, IJsselmuiden en Sprang-Capelle.
 */
export const NL_MUNICIPALITIES: MunicipalityEntry[] = [
  // Groningen
  { name: 'Groningen', province: 'Groningen', region: 'Groningen' },
  { name: 'Eemsdelta', province: 'Groningen', region: 'Groningen' },
  { name: 'Delfzijl', province: 'Groningen', region: 'Groningen' },
  { name: 'Appingedam', province: 'Groningen', region: 'Groningen' },
  { name: 'Het Hogeland', province: 'Groningen', region: 'Groningen' },
  { name: 'Winsum', province: 'Groningen', region: 'Groningen' },
  { name: 'Midden-Groningen', province: 'Groningen', region: 'Groningen' },
  { name: 'Hoogezand', province: 'Groningen', region: 'Groningen' },
  { name: 'Oldambt', province: 'Groningen', region: 'Groningen' },
  { name: 'Winschoten', province: 'Groningen', region: 'Groningen' },
  { name: 'Pekela', province: 'Groningen', region: 'Groningen' },
  { name: 'Stadskanaal', province: 'Groningen', region: 'Groningen' },
  { name: 'Veendam', province: 'Groningen', region: 'Groningen' },
  { name: 'Westerkwartier', province: 'Groningen', region: 'Groningen' },
  { name: 'Leek', province: 'Groningen', region: 'Groningen' },
  { name: 'Westerwolde', province: 'Groningen', region: 'Groningen' },
  { name: 'Haren', province: 'Groningen', region: 'Groningen' },
  { name: 'Eelde', province: 'Drenthe', region: 'Drenthe' },

  // Friesland
  { name: 'Leeuwarden', province: 'Friesland', region: 'Fryslân' },
  { name: 'Súdwest-Fryslân', province: 'Friesland', region: 'Fryslân' },
  { name: 'Sneek', province: 'Friesland', region: 'Fryslân' },
  { name: 'Smallingerland', province: 'Friesland', region: 'Fryslân' },
  { name: 'Drachten', province: 'Friesland', region: 'Fryslân' },
  { name: 'Heerenveen', province: 'Friesland', region: 'Fryslân' },
  { name: 'Waadhoeke', province: 'Friesland', region: 'Fryslân' },
  { name: 'Franeker', province: 'Friesland', region: 'Fryslân' },
  { name: 'Harlingen', province: 'Friesland', region: 'Fryslân' },
  { name: 'De Fryske Marren', province: 'Friesland', region: 'Fryslân' },
  { name: 'Joure', province: 'Friesland', region: 'Fryslân' },
  { name: 'Lemmer', province: 'Friesland', region: 'Fryslân' },
  { name: 'Noardeast-Fryslân', province: 'Friesland', region: 'Fryslân' },
  { name: 'Dokkum', province: 'Friesland', region: 'Fryslân' },
  { name: 'Opsterland', province: 'Friesland', region: 'Fryslân' },
  { name: 'Ooststellingwerf', province: 'Friesland', region: 'Fryslân' },
  { name: 'Weststellingwerf', province: 'Friesland', region: 'Fryslân' },
  { name: 'Wolvega', province: 'Friesland', region: 'Fryslân' },
  { name: 'Tytsjerksteradiel', province: 'Friesland', region: 'Fryslân' },
  { name: 'Achtkarspelen', province: 'Friesland', region: 'Fryslân' },
  { name: 'Dantumadiel', province: 'Friesland', region: 'Fryslân' },
  { name: 'Ameland', province: 'Friesland', region: 'Fryslân' },
  { name: 'Terschelling', province: 'Friesland', region: 'Fryslân' },
  { name: 'Vlieland', province: 'Friesland', region: 'Fryslân' },
  { name: 'Schiermonnikoog', province: 'Friesland', region: 'Fryslân' },

  // Drenthe
  { name: 'Assen', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Emmen', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Hoogeveen', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Meppel', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Coevorden', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Aa en Hunze', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Borger-Odoorn', province: 'Drenthe', region: 'Drenthe' },
  { name: 'De Wolden', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Midden-Drenthe', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Beilen', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Noordenveld', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Roden', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Tynaarlo', province: 'Drenthe', region: 'Drenthe' },
  { name: 'Westerveld', province: 'Drenthe', region: 'Drenthe' },

  // Overijssel (IJsselland & Twente)
  { name: 'Zwolle', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Kampen', province: 'Overijssel', region: 'IJsselland' },
  { name: 'IJsselmuiden', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Zwartewaterland', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Hasselt', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Genemuiden', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Zwartsluis', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Staphorst', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Rouveen', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Dalfsen', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Nieuwleusen', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Steenwijkerland', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Steenwijk', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Vollenhove', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Hardenberg', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Ommen', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Deventer', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Olst-Wijhe', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Raalte', province: 'Overijssel', region: 'IJsselland' },
  { name: 'Enschede', province: 'Overijssel', region: 'Twente' },
  { name: 'Hengelo', province: 'Overijssel', region: 'Twente' },
  { name: 'Almelo', province: 'Overijssel', region: 'Twente' },
  { name: 'Oldenzaal', province: 'Overijssel', region: 'Twente' },
  { name: 'Borne', province: 'Overijssel', region: 'Twente' },
  { name: 'Haaksbergen', province: 'Overijssel', region: 'Twente' },
  { name: 'Hellendoorn', province: 'Overijssel', region: 'Twente' },
  { name: 'Nijverdal', province: 'Overijssel', region: 'Twente' },
  { name: 'Hof van Twente', province: 'Overijssel', region: 'Twente' },
  { name: 'Losser', province: 'Overijssel', region: 'Twente' },
  { name: 'Rijssen-Holten', province: 'Overijssel', region: 'Twente' },
  { name: 'Tubbergen', province: 'Overijssel', region: 'Twente' },
  { name: 'Twenterand', province: 'Overijssel', region: 'Twente' },
  { name: 'Wierden', province: 'Overijssel', region: 'Twente' },
  { name: 'Dinkelland', province: 'Overijssel', region: 'Twente' },

  // Flevoland
  { name: 'Almere', province: 'Flevoland', region: 'Flevoland' },
  { name: 'Lelystad', province: 'Flevoland', region: 'Flevoland' },
  { name: 'Dronten', province: 'Flevoland', region: 'Flevoland' },
  { name: 'Noordoostpolder', province: 'Flevoland', region: 'Flevoland' },
  { name: 'Emmeloord', province: 'Flevoland', region: 'Flevoland' },
  { name: 'Urk', province: 'Flevoland', region: 'Flevoland' },
  { name: 'Zeewolde', province: 'Flevoland', region: 'Flevoland' },
  { name: 'Luttelgeest', province: 'Flevoland', region: 'Flevoland' },

  // Gelderland
  { name: 'Apeldoorn', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Epe', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Hattem', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Heerde', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Oldebroek', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Wezep', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Elburg', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Nunspeet', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Harderwijk', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Ermelo', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Putten', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Zutphen', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Doetinchem', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Winterswijk', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Aalten', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Berkelland', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Bronckhorst', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Lochem', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Montferland', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Oost Gelre', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Oude IJsselstreek', province: 'Gelderland', region: 'Noord- en Oost-Gelderland' },
  { name: 'Arnhem', province: 'Gelderland', region: 'Gelderland-Midden' },
  { name: 'Ede', province: 'Gelderland', region: 'Gelderland-Midden' },
  { name: 'Barneveld', province: 'Gelderland', region: 'Gelderland-Midden' },
  { name: 'Wageningen', province: 'Gelderland', region: 'Gelderland-Midden' },
  { name: 'Zevenaar', province: 'Gelderland', region: 'Gelderland-Midden' },
  { name: 'Duiven', province: 'Gelderland', region: 'Gelderland-Midden' },
  { name: 'Rheden', province: 'Gelderland', region: 'Gelderland-Midden' },
  { name: 'Renkum', province: 'Gelderland', region: 'Gelderland-Midden' },
  { name: 'Overbetuwe', province: 'Gelderland', region: 'Gelderland-Midden' },
  { name: 'Lingewaard', province: 'Gelderland', region: 'Gelderland-Midden' },
  { name: 'Nijmegen', province: 'Gelderland', region: 'Gelderland-Zuid' },
  { name: 'Wijchen', province: 'Gelderland', region: 'Gelderland-Zuid' },
  { name: 'Tiel', province: 'Gelderland', region: 'Gelderland-Zuid' },
  { name: 'Culemborg', province: 'Gelderland', region: 'Gelderland-Zuid' },
  { name: 'Zaltbommel', province: 'Gelderland', region: 'Gelderland-Zuid' },
  { name: 'West Betuwe', province: 'Gelderland', region: 'Gelderland-Zuid' },
  { name: 'Maasdriel', province: 'Gelderland', region: 'Gelderland-Zuid' },
  { name: 'Beuningen', province: 'Gelderland', region: 'Gelderland-Zuid' },
  { name: 'Berg en Dal', province: 'Gelderland', region: 'Gelderland-Zuid' },

  // Utrecht
  { name: 'Utrecht', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Amersfoort', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Veenendaal', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Nieuwegein', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Zeist', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Houten', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Woerden', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Soest', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Stichtse Vecht', province: 'Utrecht', region: 'Utrecht' },
  { name: 'De Bilt', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Utrechtse Heuvelrug', province: 'Utrecht', region: 'Utrecht' },
  { name: 'IJsselstein', province: 'Utrecht', region: 'Utrecht' },
  { name: 'De Ronde Venen', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Baarn', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Leusden', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Bunschoten', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Vijfheerenlanden', province: 'Utrecht', region: 'Utrecht' },
  { name: 'Wijk bij Duurstede', province: 'Utrecht', region: 'Utrecht' },

  // Noord-Holland
  { name: 'Amsterdam', province: 'Noord-Holland', region: 'Amsterdam-Amstelland' },
  { name: 'Amstelveen', province: 'Noord-Holland', region: 'Amsterdam-Amstelland' },
  { name: 'Aalsmeer', province: 'Noord-Holland', region: 'Amsterdam-Amstelland' },
  { name: 'Diemen', province: 'Noord-Holland', region: 'Amsterdam-Amstelland' },
  { name: 'Uithoorn', province: 'Noord-Holland', region: 'Amsterdam-Amstelland' },
  { name: 'Ouder-Amstel', province: 'Noord-Holland', region: 'Amsterdam-Amstelland' },
  { name: 'Haarlem', province: 'Noord-Holland', region: 'Kennemerland' },
  { name: 'Haarlemmermeer', province: 'Noord-Holland', region: 'Kennemerland' },
  { name: 'Hoofddorp', province: 'Noord-Holland', region: 'Kennemerland' },
  { name: 'Schiphol', province: 'Noord-Holland', region: 'Kennemerland' },
  { name: 'Velsen', province: 'Noord-Holland', region: 'Kennemerland' },
  { name: 'IJmuiden', province: 'Noord-Holland', region: 'Kennemerland' },
  { name: 'Beverwijk', province: 'Noord-Holland', region: 'Kennemerland' },
  { name: 'Heemskerk', province: 'Noord-Holland', region: 'Kennemerland' },
  { name: 'Zandvoort', province: 'Noord-Holland', region: 'Kennemerland' },
  { name: 'Heemstede', province: 'Noord-Holland', region: 'Kennemerland' },
  { name: 'Zaanstad', province: 'Noord-Holland', region: 'Zaanstreek-Waterland' },
  { name: 'Zaandam', province: 'Noord-Holland', region: 'Zaanstreek-Waterland' },
  { name: 'Purmerend', province: 'Noord-Holland', region: 'Zaanstreek-Waterland' },
  { name: 'Edam-Volendam', province: 'Noord-Holland', region: 'Zaanstreek-Waterland' },
  { name: 'Waterland', province: 'Noord-Holland', region: 'Zaanstreek-Waterland' },
  { name: 'Hilversum', province: 'Noord-Holland', region: 'Gooi en Vechtstreek' },
  { name: 'Gooise Meren', province: 'Noord-Holland', region: 'Gooi en Vechtstreek' },
  { name: 'Bussum', province: 'Noord-Holland', region: 'Gooi en Vechtstreek' },
  { name: 'Huizen', province: 'Noord-Holland', region: 'Gooi en Vechtstreek' },
  { name: 'Laren', province: 'Noord-Holland', region: 'Gooi en Vechtstreek' },
  { name: 'Alkmaar', province: 'Noord-Holland', region: 'Noord-Holland Noord' },
  { name: 'Hoorn', province: 'Noord-Holland', region: 'Noord-Holland Noord' },
  { name: 'Den Helder', province: 'Noord-Holland', region: 'Noord-Holland Noord' },
  { name: 'Heerhugowaard', province: 'Noord-Holland', region: 'Noord-Holland Noord' },
  { name: 'Dijk en Waard', province: 'Noord-Holland', region: 'Noord-Holland Noord' },
  { name: 'Hollands Kroon', province: 'Noord-Holland', region: 'Noord-Holland Noord' },
  { name: 'Schagen', province: 'Noord-Holland', region: 'Noord-Holland Noord' },
  { name: 'Enkhuizen', province: 'Noord-Holland', region: 'Noord-Holland Noord' },
  { name: 'Medemblik', province: 'Noord-Holland', region: 'Noord-Holland Noord' },
  { name: 'Castricum', province: 'Noord-Holland', region: 'Noord-Holland Noord' },
  { name: 'Texel', province: 'Noord-Holland', region: 'Noord-Holland Noord' },

  // Zuid-Holland
  { name: 'Rotterdam', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Schiedam', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Vlaardingen', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Spijkenisse', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Nissewaard', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Capelle aan den IJssel', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Barendrecht', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Ridderkerk', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Maassluis', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Hoek van Holland', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Voorne aan Zee', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Lansingerland', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Krimpen aan den IJssel', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Goeree-Overflakkee', province: 'Zuid-Holland', region: 'Rotterdam-Rijnmond' },
  { name: 'Den Haag', province: 'Zuid-Holland', region: 'Haaglanden' },
  { name: "'s-Gravenhage", province: 'Zuid-Holland', region: 'Haaglanden' },
  { name: 'Scheveningen', province: 'Zuid-Holland', region: 'Haaglanden' },
  { name: 'Zoetermeer', province: 'Zuid-Holland', region: 'Haaglanden' },
  { name: 'Delft', province: 'Zuid-Holland', region: 'Haaglanden' },
  { name: 'Rijswijk', province: 'Zuid-Holland', region: 'Haaglanden' },
  { name: 'Leidschendam-Voorburg', province: 'Zuid-Holland', region: 'Haaglanden' },
  { name: 'Westland', province: 'Zuid-Holland', region: 'Haaglanden' },
  { name: 'Pijnacker-Nootdorp', province: 'Zuid-Holland', region: 'Haaglanden' },
  { name: 'Wassenaar', province: 'Zuid-Holland', region: 'Haaglanden' },
  { name: 'Leiden', province: 'Zuid-Holland', region: 'Hollands Midden' },
  { name: 'Alphen aan den Rijn', province: 'Zuid-Holland', region: 'Hollands Midden' },
  { name: 'Gouda', province: 'Zuid-Holland', region: 'Hollands Midden' },
  { name: 'Katwijk', province: 'Zuid-Holland', region: 'Hollands Midden' },
  { name: 'Noordwijk', province: 'Zuid-Holland', region: 'Hollands Midden' },
  { name: 'Waddinxveen', province: 'Zuid-Holland', region: 'Hollands Midden' },
  { name: 'Bodegraven-Reeuwijk', province: 'Zuid-Holland', region: 'Hollands Midden' },
  { name: 'Krimpenerwaard', province: 'Zuid-Holland', region: 'Hollands Midden' },
  { name: 'Dordrecht', province: 'Zuid-Holland', region: 'Zuid-Holland Zuid' },
  { name: 'Zwijndrecht', province: 'Zuid-Holland', region: 'Zuid-Holland Zuid' },
  { name: 'Gorinchem', province: 'Zuid-Holland', region: 'Zuid-Holland Zuid' },
  { name: 'Papendrecht', province: 'Zuid-Holland', region: 'Zuid-Holland Zuid' },
  { name: 'Sliedrecht', province: 'Zuid-Holland', region: 'Zuid-Holland Zuid' },
  { name: 'Hoeksche Waard', province: 'Zuid-Holland', region: 'Zuid-Holland Zuid' },
  { name: 'Molenlanden', province: 'Zuid-Holland', region: 'Zuid-Holland Zuid' },

  // Zeeland
  { name: 'Middelburg', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Vlissingen', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Goes', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Terneuzen', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Hulst', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Sluis', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Borsele', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Schouwen-Duiveland', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Tholen', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Veere', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Kapelle', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Noord-Beveland', province: 'Zeeland', region: 'Zeeland' },
  { name: 'Reimerswaal', province: 'Zeeland', region: 'Zeeland' },

  // Noord-Brabant
  { name: 'Breda', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Tilburg', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Roosendaal', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Bergen op Zoom', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Oosterhout', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Waalwijk', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Sprang-Capelle', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Heusden', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Loon op Zand', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Kaatsheuvel', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Dongen', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Etten-Leur', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Moerdijk', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Halderberge', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Altena', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: 'Drimmelen', province: 'Noord-Brabant', region: 'Midden- en West-Brabant' },
  { name: "'s-Hertogenbosch", province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Den Bosch', province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Oss', province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Meierijstad', province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Veghel', province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Uden', province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Maashorst', province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Land van Cuijk', province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Boxtel', province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Vught', province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Bernheze', province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Volkel', province: 'Noord-Brabant', region: 'Brabant-Noord' },
  { name: 'Eindhoven', province: 'Noord-Brabant', region: 'Brabant-Zuidoost' },
  { name: 'Helmond', province: 'Noord-Brabant', region: 'Brabant-Zuidoost' },
  { name: 'Veldhoven', province: 'Noord-Brabant', region: 'Brabant-Zuidoost' },
  { name: 'Deurne', province: 'Noord-Brabant', region: 'Brabant-Zuidoost' },
  { name: 'Geldrop-Mierlo', province: 'Noord-Brabant', region: 'Brabant-Zuidoost' },
  { name: 'Valkenswaard', province: 'Noord-Brabant', region: 'Brabant-Zuidoost' },
  { name: 'Best', province: 'Noord-Brabant', region: 'Brabant-Zuidoost' },
  { name: 'Nuenen', province: 'Noord-Brabant', region: 'Brabant-Zuidoost' },
  { name: 'Son en Breugel', province: 'Noord-Brabant', region: 'Brabant-Zuidoost' },
  { name: 'Waalre', province: 'Noord-Brabant', region: 'Brabant-Zuidoost' },

  // Limburg
  { name: 'Venlo', province: 'Limburg', region: 'Limburg-Noord' },
  { name: 'Roermond', province: 'Limburg', region: 'Limburg-Noord' },
  { name: 'Weert', province: 'Limburg', region: 'Limburg-Noord' },
  { name: 'Venray', province: 'Limburg', region: 'Limburg-Noord' },
  { name: 'Peel en Maas', province: 'Limburg', region: 'Limburg-Noord' },
  { name: 'Horst aan de Maas', province: 'Limburg', region: 'Limburg-Noord' },
  { name: 'Gennep', province: 'Limburg', region: 'Limburg-Noord' },
  { name: 'Echt-Susteren', province: 'Limburg', region: 'Limburg-Noord' },
  { name: 'Maastricht', province: 'Limburg', region: 'Zuid-Limburg' },
  { name: 'Heerlen', province: 'Limburg', region: 'Zuid-Limburg' },
  { name: 'Sittard-Geleen', province: 'Limburg', region: 'Zuid-Limburg' },
  { name: 'Sittard', province: 'Limburg', region: 'Zuid-Limburg' },
  { name: 'Geleen', province: 'Limburg', region: 'Zuid-Limburg' },
  { name: 'Kerkrade', province: 'Limburg', region: 'Zuid-Limburg' },
  { name: 'Landgraaf', province: 'Limburg', region: 'Zuid-Limburg' },
  { name: 'Brunssum', province: 'Limburg', region: 'Zuid-Limburg' },
  { name: 'Valkenburg aan de Geul', province: 'Limburg', region: 'Zuid-Limburg' },
  { name: 'Meerssen', province: 'Limburg', region: 'Zuid-Limburg' },
  { name: 'Stein', province: 'Limburg', region: 'Zuid-Limburg' },
  { name: 'Beek', province: 'Limburg', region: 'Zuid-Limburg' },
];

export const REGION_TO_FEED_SLUG: Record<string, string> = {
  Groningen: 'groningen',
  'Fryslân': 'friesland',
  Friesland: 'friesland',
  Drenthe: 'drenthe',
  IJsselland: 'ijsselland',
  Twente: 'twente',
  'Noord- en Oost-Gelderland': 'noord-en-oost-gelderland',
  'Gelderland-Midden': 'gelderland-midden',
  'Gelderland-Zuid': 'gelderland-zuid',
  Flevoland: 'flevoland',
  Utrecht: 'utrecht',
  'Noord-Holland Noord': 'noord-holland-noord',
  Kennemerland: 'kennemerland',
  'Amsterdam-Amstelland': 'amsterdam-amstelland',
  'Zaanstreek-Waterland': 'zaanstreek-waterland',
  'Gooi en Vechtstreek': 'gooi-en-vechtstreek',
  Haaglanden: 'haaglanden',
  'Hollands Midden': 'hollands-midden',
  'Rotterdam-Rijnmond': 'rotterdam-rijnmond',
  'Zuid-Holland Zuid': 'zuid-holland-zuid',
  Zeeland: 'zeeland',
  'Midden- en West-Brabant': 'midden-en-west-brabant',
  'Brabant-Noord': 'brabant-noord',
  'Brabant-Zuidoost': 'brabant-zuidoost',
  'Limburg-Noord': 'limburg-noord',
  'Zuid-Limburg': 'limburg-zuid',
  'Limburg-Zuid': 'limburg-zuid',
};

export function splitCityList(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

export function buildMunicipalityOptions(
  province: string,
  region: string,
  liveIncidents: Array<{ city?: string; municipality?: string; province?: string; region?: string }>
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const addIfNew = (name?: string) => {
    const clean = (name || '').trim();
    if (clean.length < 2) return;
    const low = clean.toLowerCase();
    if (low === 'nederland' || low === 'onbekend' || low === 'unknown') return;
    if (!seen.has(low)) {
      seen.add(low);
      out.push(clean);
    }
  };

  for (const entry of NL_MUNICIPALITIES) {
    if (region && entry.region !== region) continue;
    if (province && entry.province !== province) continue;
    addIfNew(entry.name);
  }

  // Always fold in live municipalities/cities from incoming alerts (respecting active province/region)
  for (const inc of liveIncidents) {
    if (region && inc.region && inc.region !== region) continue;
    if (province && inc.province && inc.province !== province) continue;
    addIfNew(inc.municipality);
    addIfNew(inc.city);
  }

  return out.sort((a, b) => a.localeCompare(b, 'nl'));
}
