import { RouterProvider } from "react-router-dom";
import SecurityRouter from "./navigation/NaviRoutesSecurity";
//import EducationRouter from "./navigation/NaviRoutesEducation";
//import CommerceRouter from "./navigation/NaviRoutesCommerce";
import Footer from "./share/footer/components/Footer";
//FIC: import for redux
import { GET_DATA_START } from "./security/redux/thunks";
import { useDispatch } from "react-redux";
import { useEffect } from "react";

export default function AppAllModules() {
    //FIC: objeto para heredar clase de dispatch de redux.
    const dispatch = useDispatch();
    //FIC: para que solo entre la primera vez a cargar la data.
    useEffect(() => {
        dispatch(GET_DATA_START()).then(() => {
            console.log("<<END-DISPATCH>>: GET_DATA_START se ejecuto de forma correcta");
        });
    }, []);

    return (
        <>
            <div id='div-app'>
                <RouterProvider router={SecurityRouter} />
                <div id='div-footer'>
                    <Footer />
                </div>
            </div>
        </>
    );
}