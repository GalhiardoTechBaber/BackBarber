import { appDoAmbiente } from "./app";

// Entrada local usada por npm start. Abre uma porta HTTP para receber requisições.
appDoAmbiente().listen(3000, () => console.log("API em http://localhost:3000"));
