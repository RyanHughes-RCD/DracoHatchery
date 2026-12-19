Building art at the islands' pixel density (1 art pixel = 2 world pixels). One PNG per building level
(`<id>_<level>.png`), plus `lot.png` (empty lot) and `construction.png`. Each image's lowest row is the
front corner of its ground slab; `scripts/build-buildings.mjs` scales it 2x and puts that corner on the
front corner of the building's 2x2 lot. Drawn with PixelLab (create_1_direction_object, 80x80).
