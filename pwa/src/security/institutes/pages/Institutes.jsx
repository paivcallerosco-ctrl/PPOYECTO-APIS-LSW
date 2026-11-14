import { Box } from "@mui/material";
import { useState } from "react";
import InstitutesNavTab from "../components/tabs/InstitutesNavTab";
import InstitutesTab from "../components/tabs/InstitutesTab";
import BusinessTab from "../components/tabs/BusinessTab";

const Institutes = () => {

    //FIC: indicamos que al iniciar no hay ningun Instituto seleccionado.
    const [currentRowInInstitutesTab, setCurrentRowInInstitutesTab] = useState(0);

    //FIC: indicamos que el estado inicial del tab page principal por default sera INSTITUTOS.
    const [currentNameTabInPrincipalTab, setCurrentNameTabInPrincipalTab] = useState("INSTITUTOS");

    return (
        <Box>
            {/* FIC: llamada intrinsica (props) */}
            <InstitutesNavTab
                currentRowInInstitutesTab={currentRowInInstitutesTab}
                setCurrentNameTabInPrincipalTab={setCurrentNameTabInPrincipalTab}
            />

            {/* FIC: si en el tab principal esta seleccionado INSTITUTOS, muestra su pagina. */}
            {currentNameTabInPrincipalTab === "INSTITUTOS" && <InstitutesTab />}

            {/* FIC: si en el tab principal esta seleccionado NEGOCIOS, muestra su pagina. */}
            {currentNameTabInPrincipalTab === "NEGOCIOS" && <BusinessTab />}
        </Box>
    );
};
export default Institutes;