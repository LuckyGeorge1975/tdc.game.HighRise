import { residentProfiles } from './resident-profiles.js';

export default {
  directory: new URL('./', import.meta.url),
  residents: { image: 'residents.png', width: 96, height: 112, profiles: residentProfiles },
  rooms: {
    office: 'room-office.png',
    flat: 'room-flat.png',
    shop: 'room-shop.png',
    cafe: 'room-cafe.png',
    restaurant: 'room-restaurant.png',
    hotel: 'room-hotel.png',
    condo: 'room-condo.png',
    security: 'room-security.png',
    housekeeping: 'room-housekeeping.png',
    cinema: 'room-cinema.png',
    club: 'room-club.png',
    parking: 'room-parking.png',
    penthouse: 'room-penthouse.png',
  },
  placeholder: 'room-placeholder.png',
  tower: {
    lobby: 'lobby.png',
    'sky-lobby': 'sky-lobby.png',
    shaft: 'shaft.png',
    lift: 'lift.png',
    express: 'express.png',
    roof: 'roof.png',
    skyline: 'skyline.png',
  },
  colors: {
    'scene-sky': '#22364d',
    'scene-horizon': '#334e65',
    'floor-wall': '#1b2c3c',
    'floor-edge': '#72899b',
    'room-wall': '#fae7d2',
    'foundation': '#293644',
  },
};
