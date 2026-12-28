// This file is required for Expo/React Native SQLite migrations - https://orm.drizzle.team/docs/quick-sqlite/expo

import m0000 from "./0000_amusing_sunfire.sql";
import m0001 from "./0001_perfect_sebastian_shaw.sql";
import m0002 from "./0002_media_types_and_titles.sql";
import m0003 from "./0003_download_title.sql";
import journal from "./meta/_journal.json";

export default {
  journal,
  migrations: {
    m0000,
    m0001,
    m0002,
    m0003,
  },
};
