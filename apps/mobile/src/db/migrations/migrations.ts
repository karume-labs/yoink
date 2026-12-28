// This file is required for Expo/React Native SQLite migrations - https://orm.drizzle.team/quick-sqlite/expo

import m0000 from "@/db/migrations/0000_amusing_sunfire.sql";
import m0001 from "@/db/migrations/0001_perfect_sebastian_shaw.sql";
import m0002 from "@/db/migrations/0002_media_types_and_titles.sql";
import m0003 from "@/db/migrations/0003_download_title.sql";
import journal from "@/db/migrations/meta/_journal.json";

export default {
  journal,
  migrations: {
    m0000,
    m0001,
    m0002,
    m0003,
  },
};
