import { createGateway, KeyStore } from "../../src/index.ts";
import config from "./gateway.config.ts";

export { KeyStore };
export default createGateway(config);
