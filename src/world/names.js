// Fictional business-name generator. Every shopfront in the game gets an invented name; any generated
// name that collides with a real business name present in the map data is rejected.
import { mulberry32, pick } from '../core/util.js';

const SURNAMES = ['Brady', 'Farrelly', 'Lynch', 'Sheridan', 'Mooney', 'Duffy', 'Carolan', 'Cassidy', 'Dolan', 'Finnegan', 'Gaffney', 'Halpin', 'Kiernan', 'McCabe', 'McGovern', 'Nulty', 'Rourke', 'Plunkett', 'Rooney', 'Tully', 'Yore', 'Mulvany', 'Curran', 'Daly', 'Heery', 'Geraghty', 'Coyle', 'Tormey', 'Gilsenan', 'Flood', 'Bennett', 'Carty', 'Donegan', 'Fagan', 'Gogarty', 'Hoey', 'Keappock', 'Lenehan', 'Mahon', 'Nangle', 'Ward', 'Swan', 'Tighe', 'Usher', 'Wall', 'Moran', 'Cooney', 'Dempsey', 'Foley', 'Grogan'];
const PUB_NAMES = ['The Crooked Heron', 'The Salmon\u2019s Leap', 'The Mill Race', 'The Three Rivers', 'The Weir', 'The Thirsty Scholar', 'The Fiddler\u2019s Rest', 'The Brown Trout', 'The Lamplighter', 'The Forge', 'The Hurler\u2019s Arms', 'The Red Kite', 'The Blackthorn', 'The Old Tannery', 'The Corncrake', 'The Ploughman', 'The Ramparts Inn', 'The Stray Sod'];
const CAFES = ['Boyneside Caf\u00e9', 'The Daily Scone', 'Bluebell Tea Rooms', 'Bean There', 'The Copper Kettle', 'Crumbs', 'The Buttery', 'Mugs & Kisses', 'Flat White Lies', 'The Proving Room'];
const TAKEAWAYS = ['The Golden Chipper', 'Marco\u2019s Takeaway', 'Spice Garden', 'Jade Palace', 'The Battered Cod', 'Luigi\u2019s', 'Kebab Corner', 'Pizza Dolce', 'Wok This Way', 'The Salty Chip'];
const RESTAURANTS = ['The Hungry Monk', 'Saffron House', 'The Granary', 'Casa Rossa', 'The Weir Kitchen', 'Thyme & Tide', 'The Linen Room', 'Bamboo Garden'];
const BOOKIES = ['Lucky Furlong Bookmakers', 'Photo Finish Racing', 'The Odds Shop', 'Tote & Trot'];
const HAIR = ['Curl Up & Dye', 'Shear Class', 'Headlines', 'The Chop Shop Barbers', 'Hair Force One', 'Snip Snip', 'Tangles', 'A Cut Above'];
const SUPER = ['ValuFresh', 'SuperSaver', 'FreshWay', 'MegaMart', 'Greenfield Foods'];
const CONV = ['Corner Stores', 'The Daily Shop', 'QuickStop', 'Nite & Day', 'The Pantry'];
const BANKS = ['Bank of Leinster', 'Royal County Savings', 'Tara Building Society', 'First Boyne Bank'];
const GENERIC = [s => `${s}\u2019s`, s => `${s} & Sons`, s => `${s} Hardware`, s => `${s} Jewellers`, s => `${s}\u2019s Newsagents`, s => `${s} Footwear`, s => `${s} Menswear`, s => `${s} Electrical`, s => `${s}\u2019s Bakery`, s => `${s} Fashions`, s => `${s} Opticians`, s => `${s} & Co. Solicitors`, s => `${s} Auctioneers`, s => `${s}\u2019s Gift Shop`, s => `${s} Travel`, s => `${s}\u2019s Bookshop`, s => `The ${s} Gallery`, s => `${s} Insurances`, s => `${s}\u2019s Flowers`, s => `${s} Sports`];

export class NameGen {
  constructor(realNames = []) {
    this.words = new Set(); this.full = new Set();
    for (const n of realNames) { this.full.add(n.toLowerCase()); for (const w of n.toLowerCase().split(/[^a-z\u00e0-\u00ff]+/)) if (w.length > 3) this.words.add(w); }
    this.surnames = SURNAMES.filter(s => !this.words.has(s.toLowerCase()));
  }
  ok(name) { return !this.full.has(name.toLowerCase()); }
  styleFor(cat) { return cat === 'pub' || cat === 'bar' || cat === 'nightclub' ? 'pub' : /fast_food|pharmacy|bank|post_office|bookmaker|supermarket|department_store|convenience|variety_store|fuel/.test(cat || '') ? 'bold' : 'serif'; }
  // Returns { text, style } for a building id and category string from the map data.
  make(id, cat) {
    const r = mulberry32(id * 2654435761 >>> 0); r(); const s = pick(this.surnames, r()); cat = cat || 'shop';
    let text, style = 'serif';
    const from = list => { for (let i = 0; i < 6; i++) { const t = pick(list, r()); if (this.ok(t)) return t; } return `${s}\u2019s`; };
    if (cat === 'pub' || cat === 'bar' || cat === 'nightclub') { text = r() < 0.5 ? from(PUB_NAMES) : (r() < 0.5 ? `${s}\u2019s Bar` : `${s}\u2019s`); style = 'pub'; }
    else if (cat === 'cafe' || cat === 'shop:bakery') text = from(CAFES);
    else if (cat === 'fast_food') { text = from(TAKEAWAYS); style = 'bold'; }
    else if (cat === 'restaurant') text = from(RESTAURANTS);
    else if (cat === 'pharmacy') { text = `${s}\u2019s Pharmacy`; style = 'bold'; }
    else if (cat === 'bank') { text = from(BANKS); style = 'bold'; }
    else if (cat === 'post_office') { text = 'Post Office \u00b7 Oifig an Phoist'; style = 'bold'; }
    else if (cat === 'shop:butcher') text = `${s} Family Butchers`;
    else if (cat === 'shop:bookmaker') { text = from(BOOKIES); style = 'bold'; }
    else if (cat === 'shop:hairdresser' || cat === 'shop:beauty') text = from(HAIR);
    else if (cat === 'shop:supermarket' || cat === 'shop:department_store') { text = from(SUPER); style = 'bold'; }
    else if (cat === 'shop:convenience' || cat === 'shop:variety_store') { text = r() < 0.5 ? `${s}\u2019s Foodstore` : from(CONV); style = 'bold'; }
    else if (cat === 'shop:clothes' || cat === 'shop:shoes') text = pick([`${s} & Daughters Drapery`, `${s} Fashions`, `${s} Menswear`, `${s} Footwear`], r());
    else if (cat === 'shop:furniture' || cat === 'shop:doityourself' || cat === 'shop:houseware') { text = pick([`${s} Home & Hardware`, `${s} Furniture`, `${s} DIY`], r()); style = 'bold'; }
    else if (cat === 'shop:car' || cat === 'fuel') { text = pick([`${s} Motors`, `${s}\u2019s Garage`], r()); style = 'bold'; }
    else if (cat === 'cinema') { text = 'The Lyric Cinema'; style = 'bold'; }
    else if (cat === 'hotel') text = pick(['The Boyne Arms Hotel', 'Tara Court Hotel', 'The Royal County Hotel'], r());
    else text = pick(GENERIC, r())(s);
    if (!this.ok(text)) text = `${s} & Co.`;
    return { text, style };
  }
}
