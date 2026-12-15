const services = [
  { id:'haircut-beard', name:'Haircuts & Beard', description:'A complete grooming experience combining a precision haircut with carefully detailed beard work. Every element is considered, from your hairline and shape to the final beard finish.', starting_price:65, display_order:1, is_active:true },
  { id:'bald-beard', name:'Bald Head & Beard', description:'Clean, intentional bald-head grooming paired with detailed beard maintenance. A refined finish designed to complement your features and maintain a sharp appearance.', starting_price:55, display_order:2, is_active:true },
  { id:'cutz', name:'Cutz', description:'A precision cut built around your texture, head shape, and lifestyle. Every detail considered from first clip to final finish.', starting_price:50, display_order:3, is_active:true }
];
const hours = [
  { day_of_week:0, name:'Sunday', windows:[['08:00','14:00']] },
  { day_of_week:1, name:'Monday', windows:[['10:00','14:00'],['15:00','19:00']] },
  { day_of_week:2, name:'Tuesday', windows:[] },
  { day_of_week:3, name:'Wednesday', windows:[['10:00','14:00'],['15:00','19:30']] },
  { day_of_week:4, name:'Thursday', windows:[['09:00','14:00'],['15:00','21:00']] },
  { day_of_week:5, name:'Friday', windows:[['09:00','14:00'],['15:00','22:00']] },
  { day_of_week:6, name:'Saturday', windows:[] }
];
module.exports = { services, hours };
