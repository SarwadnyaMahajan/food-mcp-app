import { importCatalogue } from "./catalogue";
import { connect } from "./client";

const connection = await connect();
console.log("seeded", await importCatalogue(connection.db));
await connection.close();
