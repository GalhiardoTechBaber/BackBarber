import { appDoAmbiente } from "./app";

appDoAmbiente().listen(3000, () => console.log("API em http://localhost:3000"));
