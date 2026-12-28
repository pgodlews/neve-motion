# Névé Motion data notices

## Route database

Road lines and mapped roadside features © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
The OpenStreetMap-derived database is available under the
[Open Database Licence 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
We routed between waypoints, selected nearby features and simplified geometry.
Download the [machine-readable catalogue](index.json) and each corresponding
`<id>.json` file in this directory, for example [Hardknott](hardknott.json).
The [England routing graph](https://huggingface.co/datasets/pgodlews/neve-roads-england)
is available separately under the same licence.

Race names identify historical events.
These courses are unofficial. We reconstructed them to the best of our knowledge
using OpenStreetMap and other publicly available information. Névé Motion has
no affiliation with or endorsement from race organisers, teams or athletes.
[Report a course error on GitHub](https://github.com/pgodlews/neve-motion/issues). Please include the course name
and a public source for the correction.

## English terrain and land cover

The following layers use the [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

* Environment Agency LiDAR composite. © Environment Agency copyright and/or database right 2022. All rights reserved.
* OS Terrain 50. Contains OS data © Crown copyright and database right 2026.
* Crop Map of England. © Rural Payments Agency copyright and/or database right 2024. All rights reserved.
* National Forest Inventory England 2024. © Forestry Commission copyright. Contains Ordnance Survey data © Crown copyright and database right 2025.

## Weather

[Névé ERA5-Land](https://huggingface.co/datasets/pgodlews/neve-era5-land) and
[Névé ERA5](https://huggingface.co/datasets/pgodlews/neve-era5) © 2026 Piotr Godlewski,
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Contains modified Copernicus
Climate Change Service information (1979–2026). Neither the European Commission nor
ECMWF is responsible for any use of this information. We sample weather along the route.
[Open-Meteo](https://open-meteo.com/) forecasts use CC BY 4.0 and are converted to simulation inputs.

[UK radar](https://huggingface.co/datasets/pgodlews/neve-uk-rain-radar) is interpolated between scans.
Met Office UK Radar Observations © British Crown copyright, Met Office,
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) from 21 December 2024.
Earlier [Met Office Nimrod scans](https://catalogue.ceda.ac.uk/uuid/27dd6ffba67f667a18c62de5c3456350)
contain Met Office public sector information © Crown copyright, OGL v3.
