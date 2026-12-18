<?php

/*
 * Server-side cache of OpenStreetMap roads for the route planner. The world is cut into fixed tiles; a tile is fetched
 * from Overpass once and then served to every device until it is older than ttl_days (stale tiles are used when
 * Overpass is down). Overpass is a public service, so only a generic client name is sent.
 */
return [
    'overpass_urls' => [
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
        'https://overpass.private.coffee/api/interpreter',
        'https://overpass.openstreetmap.fr/api/interpreter',
        'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    ],
    // Tile size in degrees: 0.02 lat is about 2.2 km, 0.03 lon about 2.0 km at 52 degrees north.
    'tile_lat' => 0.02,
    'tile_lon' => 0.03,
    'ttl_days' => 30,
    'max_tiles' => 64,
    // The most tiles the background preload may cover (a 20 km radius is about 400 tiles).
    'warm_max_tiles' => 600,
    // One request stays under the web server's 60 s read timeout: after the budget the rest of the tiles is left for a retry.
    'budget_seconds' => 35,
    // Pause after each fetched tile (milliseconds).
    'pause_ms' => 400,
    'timeout_seconds' => 25,
    'highways' => ['footway', 'path', 'pedestrian', 'cycleway', 'track', 'residential', 'living_street', 'service', 'unclassified', 'tertiary', 'secondary', 'primary', 'tertiary_link', 'secondary_link', 'primary_link', 'road'],
];
