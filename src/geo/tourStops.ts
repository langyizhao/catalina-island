export interface TourStop {
  id: string;
  name: string;
  shortName: string;
  lat: number;
  lon: number;
  headingRad: number;
  description: string;
}

/**
 * Heading convention: 0 = North (-Z), +PI/2 = East (+X), -PI/2 = West (-X).
 */
export const TOUR_STOPS: TourStop[] = [
  {
    id: 'pebbly-125-start',
    name: '125 Pebbly Beach Rd',
    shortName: '125 Pebbly Beach',
    lat: 33.34374,
    lon: -118.32258,
    headingRad: -2.25,
    description: 'Golf cart rental hub on Pebbly Beach Rd overlooking Avalon Harbor',
  },
  {
    id: 'crescent-waterfront',
    name: 'Crescent Ave Waterfront',
    shortName: 'Crescent Ave',
    lat: 33.34372,
    lon: -118.32568,
    headingRad: -0.74,
    description: 'Brick waterfront promenade facing Green Pleasure Pier and Catalina Casino',
  },
  {
    id: 'catalina-casino',
    name: 'Catalina Casino Point',
    shortName: 'Catalina Casino',
    lat: 33.34845,
    lon: -118.32668,
    headingRad: 0.48,
    description: 'Iconic 1929 Art Deco circular ballroom on Avalon Bay',
  },
  {
    id: 'chimes-tower',
    name: 'Chimes Tower Overlook',
    shortName: 'Chimes Tower',
    lat: 33.3474,
    lon: -118.3286,
    headingRad: 0.95,
    description: 'Hillside scenic drive past the historic Spanish mission bell tower',
  },
  {
    id: 'mt-ada',
    name: 'Mt. Ada Scenic Vista',
    shortName: 'Mt. Ada',
    lat: 33.3396,
    lon: -118.3252,
    headingRad: -0.55,
    description: 'Elevated panoramic terrace above Avalon Harbor & Wrigley Mansion',
  },
  {
    id: 'wrigley-memorial',
    name: 'Wrigley Memorial & Canyon',
    shortName: 'Wrigley Memorial',
    lat: 33.3248,
    lon: -118.3412,
    headingRad: -2.25,
    description: 'Upper Avalon Canyon botanical garden & stone monument tower',
  },
  {
    id: 'pebbly-beach',
    name: 'Pebbly Beach & Heliport',
    shortName: 'Pebbly Beach',
    lat: 33.3368,
    lon: -118.3119,
    headingRad: 2.35,
    description: 'Coastal road along the island heliport (future Helicopter hub)',
  },
  {
    id: 'airport-in-the-sky',
    name: 'Airport in the Sky',
    shortName: 'Airport Sky',
    lat: 33.4045,
    lon: -118.4158,
    headingRad: -1.1,
    description: '1,600 ft ridge-top backcountry airfield reached via Stage Rd',
  },
  {
    id: 'two-harbors',
    name: 'Two Harbors Isthmus',
    shortName: 'Two Harbors',
    lat: 33.4418,
    lon: -118.4978,
    headingRad: -0.8,
    description: 'Remote West End village between Isthmus Cove & Catalina Harbor',
  },
];
