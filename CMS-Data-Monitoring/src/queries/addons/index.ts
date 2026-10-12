import addOnCoverageQuery from "./addon-coverage.dax?raw";

const connection = "cmsData";

export function addOnCoverage() {
    return { connection, query: addOnCoverageQuery };
}
