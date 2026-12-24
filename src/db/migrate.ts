import { connect } from "./client";

const connection = await connect();
await connection.migrate();
await connection.close();
console.log("migrations applied");
