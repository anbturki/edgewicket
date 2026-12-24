import { createGateway, KeyStore } from "edgewicket";
import config from "./gateway.config.ts";

export { KeyStore };
export default createGateway(config);
