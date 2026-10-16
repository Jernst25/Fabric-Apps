import positionTableQuery from "./position-table.dax?raw";

const connection = "cmsData";

/** Funded positions per deal: fund badges on Status by Fund and the Swiss Held flag on every tab. */
export function quarterlyPositionTable() {
    return { connection, query: positionTableQuery };
}
